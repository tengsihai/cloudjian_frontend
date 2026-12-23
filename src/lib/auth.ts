import {
  AuthenticationDetails,
  CognitoUser,
  CognitoRefreshToken,
  CognitoUserPool,
  type CognitoUserSession,
} from 'amazon-cognito-identity-js';
import { CLIENT_ID, USER_POOL_ID, useCognito } from './config';
import { AUTH_SESSION_STALE_MESSAGE } from './errors';
import { storageRead, storageRemove, storageSet } from './storage';
import type { SessionUser } from './types';

const AUTH_KEY = ['cloudjian', 'auth', 'v1'].join('.');
/** 供多标签页通过 storage 事件同步登录态。 */
export const AUTH_STORAGE_KEY = AUTH_KEY;

export interface AuthSession {
  accessToken: string;
  idToken: string;
  /** Cognito RefreshToken；用于自动续期 AccessToken，有效期自登录起固定 14 天。 */
  refreshToken?: string;
  expiresAt: number;
  user: SessionUser;
  /** 首登/重置后待强制改密（真实环境由后端 428 触发，mock 由演示账号标记） */
  mustChangePassword?: boolean;
}

// localStorage 被禁用或写满时，登录态回退到当前标签页内存，至少保证本次会话可用。
let memorySession: AuthSession | null = null;
let memoryOnlySession = false;

function writeSessionStorage(session: AuthSession): void {
  memorySession = session;
  if (memoryOnlySession) return;
  if (!storageSet(AUTH_KEY, JSON.stringify(session))) memoryOnlySession = true;
}

function clearSessionStorage(): void {
  memorySession = null;
  if (memoryOnlySession) return;
  if (!storageRemove(AUTH_KEY)) memoryOnlySession = true;
}

interface DemoAccount {
  password: string;
  user: SessionUser;
  mustChangePassword?: boolean;
}

const DEMO_ACCOUNTS: Record<string, DemoAccount> = {
  'zhang.wei': {
    password: 'demo',
    user: { user_uuid: 'u-me', username: 'zhang.wei', role: 'admin' },
  },
  'li.na': {
    password: 'demo',
    user: { user_uuid: 'u-li', username: 'li.na', role: 'user' },
  },
  'wang.bo': {
    password: 'demo',
    user: { user_uuid: 'u-wang', username: 'wang.bo', role: 'user' },
  },
  newbie: {
    password: 'demo',
    user: { user_uuid: 'u-newbie', username: 'newbie', role: 'user' },
    mustChangePassword: true,
  },
};

const pool = useCognito
  ? new CognitoUserPool({ UserPoolId: USER_POOL_ID, ClientId: CLIENT_ID })
  : null;

let currentUser: CognitoUser | null = null;

function encodeDemoToken(user: SessionUser) {
  const payload = {
    sub: user.user_uuid,
    'cognito:username': user.username,
    'cognito:groups': [user.role],
    exp: Math.floor(Date.now() / 1000) + 20 * 60 * 60,
  };
  return btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function authErrorMessage(err: unknown): string {
  const rawMessage = (err as { message?: string } | null)?.message ?? '';
  const code = (err as { code?: string; name?: string } | null)?.code
    ?? (err as { name?: string } | null)?.name
    ?? '';
  // Cognito 对禁用账号返回 NotAuthorizedException("User is disabled.")，需先于
  // 通用凭证错误识别，给出「账号已禁用，请联系管理员」。
  if (/disabled/i.test(rawMessage) || code === 'UserDisabledException') {
    return '账号已禁用，请联系管理员';
  }
  switch (code) {
    case 'NotAuthorizedException':
    case 'UserNotFoundException':
      return '用户名或密码错误';
    case 'UserNotConfirmedException':
      return '账号尚未完成验证，请联系管理员';
    case 'PasswordResetRequiredException':
      return '需要先重置密码，请联系管理员';
    case 'TooManyRequestsException':
      return '尝试过于频繁，请稍后再试';
    case 'InvalidPasswordException':
      return '密码不符合要求';
    default:
      return rawMessage || '登录失败，请稍后重试';
  }
}

function sessionFromCognito(user: CognitoUser): AuthSession {
  const cognitoSession: CognitoUserSession | null = user.getSignInUserSession();
  if (!cognitoSession) throw new Error(AUTH_SESSION_STALE_MESSAGE);
  const accessToken = cognitoSession.getAccessToken();
  const idToken = cognitoSession.getIdToken();
  const payload = idToken.decodePayload() as Record<string, unknown>;
  const groups = Array.isArray(payload['cognito:groups']) ? (payload['cognito:groups'] as string[]) : [];
  const session: AuthSession = {
    accessToken: accessToken.getJwtToken(),
    idToken: idToken.getJwtToken(),
    refreshToken: cognitoSession.getRefreshToken()?.getToken(),
    expiresAt: accessToken.getExpiration() * 1000,
    user: {
      user_uuid: String(payload.sub ?? ''),
      username: String(payload['cognito:username'] ?? user.getUsername()),
      role: groups.includes('admin') ? 'admin' : 'user',
    },
    mustChangePassword: false,
  };
  writeSessionStorage(session);
  currentUser = user;
  return session;
}

export async function signIn(username: string, password: string): Promise<AuthSession> {
  if (!pool) {
    await new Promise((resolve) => window.setTimeout(resolve, 260));
    const account = DEMO_ACCOUNTS[username.trim()];
    if (!account || account.password !== password) {
      throw new Error('用户名或密码错误');
    }
    const session: AuthSession = {
      accessToken: encodeDemoToken(account.user),
      idToken: encodeDemoToken(account.user),
      refreshToken: `demo-refresh-${account.user.user_uuid}`,
      expiresAt: Date.now() + 20 * 60 * 60 * 1000,
      user: account.user,
      mustChangePassword: account.mustChangePassword === true,
    };
    writeSessionStorage(session);
    return session;
  }

  const cognitoUser = new CognitoUser({ Username: username.trim(), Pool: pool });
  const details = new AuthenticationDetails({ Username: username.trim(), Password: password });

  return new Promise<AuthSession>((resolve, reject) => {
    cognitoUser.authenticateUser(details, {
      onSuccess: () => {
        try {
          resolve(sessionFromCognito(cognitoUser));
        } catch (err) {
          reject(err);
        }
      },
      onFailure: (err) => reject(new Error(authErrorMessage(err))),
      newPasswordRequired: () => {
        // 开号/重置已改为永久密码，正常流程走不到这里；存量临时密码用户需
        // 管理员重置密码后再登录（见共同文档 04「重置密码」）。
        reject(new Error('账号需要管理员重置密码后再登录'));
      },
    });
  });
}

export function saveSession(session: AuthSession): void {
  writeSessionStorage(session);
}

export function getSession(): AuthSession | null {
  if (memoryOnlySession) return memorySession;
  const read = storageRead(AUTH_KEY);
  if (!read.ok) {
    memoryOnlySession = true;
    return memorySession;
  }
  const raw = read.value;
  if (!raw) {
    memorySession = null;
    return null;
  }
  try {
    const session = JSON.parse(raw) as AuthSession;
    if (!session.accessToken) {
      clearSessionStorage();
      return null;
    }
    // access token 过期但还有 refresh token 时保留会话，由下一次请求续期。
    if (session.expiresAt <= Date.now() && !session.refreshToken) {
      clearSessionStorage();
      return null;
    }
    memorySession = session;
    return session;
  } catch {
    clearSessionStorage();
    return null;
  }
}

/**
 * 其他标签页改写登录态（storage 事件）时强制重读存储：即使本标签页此前因写入失败
 * 降级为内存会话，也要同步其他标签页的退出 / 续期。
 */
export function reloadSessionFromStorage(): AuthSession | null {
  if (!memoryOnlySession) return getSession();
  const read = storageRead(AUTH_KEY);
  if (!read.ok) return memorySession;
  // 其他标签页已成功写入存储，解除内存降级后再走统一解析逻辑。
  memoryOnlySession = false;
  return getSession();
}

let refreshInFlight: Promise<AuthSession | null> | null = null;

function publishSession(session: AuthSession): AuthSession {
  writeSessionStorage(session);
  window.dispatchEvent(new CustomEvent('cloudjian:session', { detail: session }));
  return session;
}

type LocksLike = {
  request: <T>(name: string, task: () => Promise<T>) => Promise<T>;
};

/** 同一浏览器多个标签页共用一份 RefreshToken；轮换时用 Web Locks 串行化，避免互相作废。 */
function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = (navigator as unknown as { locks?: LocksLike }).locks;
  return locks ? locks.request('cloudjian:auth:refresh', task) : task();
}

/** 用 RefreshToken 换新 AccessToken（当前用户池关闭轮换，走 REFRESH_TOKEN_AUTH）。 */
export async function refreshSession(): Promise<AuthSession | null> {
  if (refreshInFlight) return refreshInFlight;
  const base = getSession();
  if (!base?.refreshToken) return null;

  const run = async (): Promise<AuthSession | null> => {
    // 等锁期间别的标签页可能已完成轮换，直接采用它的新会话，避免二次轮换。
    const stored = getSession();
    if (!stored?.refreshToken) return null;
    if (stored.accessToken !== base.accessToken && stored.expiresAt > Date.now()) return stored;

    if (!pool) {
      const account = DEMO_ACCOUNTS[stored.user.username];
      if (!account) return null;
      const next: AuthSession = {
        ...stored,
        accessToken: encodeDemoToken(account.user),
        idToken: encodeDemoToken(account.user),
        expiresAt: Date.now() + 20 * 60 * 60 * 1000,
      };
      return publishSession(next);
    }

    return new Promise<AuthSession | null>((resolve) => {
      const user = new CognitoUser({ Username: stored.user.username, Pool: pool });
      const refreshToken = new CognitoRefreshToken({ RefreshToken: stored.refreshToken! });
      user.refreshSession(refreshToken, (err, session) => {
        if (err || !session) {
          resolve(null);
          return;
        }
        try {
          user.setSignInUserSession(session);
          resolve(publishSession(sessionFromCognito(user)));
        } catch {
          resolve(null);
        }
      });
    });
  };

  refreshInFlight = withRefreshLock(run)
    .catch(() => null)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

/**
 * 业务接口 401 兜底：先看别的标签页是否已续期；否则主动换一次 token。
 * 返回可直接重试的新 token；拿不到说明 refresh token 已失效，应由调用方登出。
 */
export async function recoverSession(usedToken: string | null): Promise<string | null> {
  const current = getSession();
  if (current && current.accessToken !== usedToken) return current.accessToken;
  const refreshed = await refreshSession();
  if (refreshed) return refreshed.accessToken;
  const again = getSession();
  if (again && again.accessToken !== usedToken) return again.accessToken;
  return null;
}

/** 供请求前调用：access token 快到期或已过期时自动续期。 */
export async function getAccessTokenAsync(): Promise<string | null> {
  const session = getSession();
  if (!session) return null;
  if (session.expiresAt > Date.now() + 60_000) return session.accessToken;
  const refreshed = await refreshSession();
  return refreshed?.accessToken ?? session.accessToken;
}

export async function refreshIfNeeded(): Promise<void> {
  const session = getSession();
  if (session?.refreshToken && session.expiresAt <= Date.now() + 60_000) {
    await refreshSession();
  }
}

export function signOut() {
  try {
    currentUser?.signOut();
  } catch {
    // Cognito 侧失败不影响本地清理
  }
  currentUser = null;
  clearSessionStorage();
}

/** 账号被禁用 / 删除中：清会话并回登录页提示账号状态已变更。 */
export function onAccountDisabled() {
  onUnauthorized('account-changed');
}

/** 业务接口 401：清会话并回登录页，保留回跳地址；账号状态变更时带提示参数。 */
export function onUnauthorized(notice?: 'account-changed') {
  signOut();
  const here = `${window.location.pathname}${window.location.search}`;
  const onLogin = here.startsWith('/login');
  if (onLogin && !notice) return;
  const params = new URLSearchParams();
  if (!onLogin) params.set('redirect', here);
  if (notice) params.set('notice', notice);
  const query = params.toString();
  const target = `/login${query ? `?${query}` : ''}`;
  if (onLogin && `${window.location.pathname}${window.location.search}` === target) return;
  window.location.assign(target);
}

/**
 * 校验登录回跳地址：只允许站内绝对路径，拒绝 //host、/\host、协议 URL 与控制字符，
 * 避免 `//evil.com` 使 history.pushState 抛 SecurityError 或跳向外部站点。
 */
export function safeLoginRedirect(raw: string | null | undefined, fallback = '/notes'): string {
  if (!raw || !raw.startsWith('/')) return fallback;
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return fallback;
    // 点段归一后可能变成 //host（如 /..//evil.com），仍按非法处理。
    if (url.pathname.startsWith('//')) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

/** 后端 428 PASSWORD_CHANGE_REQUIRED：会话保留，跳强制改密页。 */
export function onPasswordChangeRequired() {
  if (window.location.pathname !== '/change-password') {
    window.location.assign('/change-password');
  }
}
/** 8–20 位，含大写、小写、数字；不强制符号（03-需求文档「认证与账号」）。 */
export function validatePassword(
  password: string,
  t: (zh: string) => string = (zh) => zh,
): string | null {
  if (password.length < 8 || password.length > 20) return t('密码长度需为 8–20 位');
  if (!/[A-Z]/.test(password)) return t('密码需包含大写字母');
  if (!/[a-z]/.test(password)) return t('密码需包含小写字母');
  if (!/[0-9]/.test(password)) return t('密码需包含数字');
  return null;
}

/** mock 环境：改密成功后清掉演示账号的待改密标记（真实环境由后端注册表清除）。 */
export function markDemoPasswordChanged(username: string): void {
  const account = DEMO_ACCOUNTS[username.trim()];
  if (account) account.mustChangePassword = false;
}

export const DEMO_LOGIN_HINT = useCognito
  ? ''
  : 'zhang.wei / demo；newbie / demo 可演示首登改密';
