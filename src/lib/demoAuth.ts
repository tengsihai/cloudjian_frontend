import type { SessionUser } from './types';

/**
 * 仅本地演示（未配置 VITE_USER_POOL_ID / VITE_CLIENT_ID）使用的账号与令牌工具。
 * 独立模块便于生产构建通过条件动态导入整块剔除演示数据。
 */
export interface DemoAccount {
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

export function findDemoAccount(username: string): DemoAccount | undefined {
  return DEMO_ACCOUNTS[username.trim()];
}

export function encodeDemoToken(user: SessionUser) {
  const payload = {
    sub: user.user_uuid,
    'cognito:username': user.username,
    'cognito:groups': [user.role],
    exp: Math.floor(Date.now() / 1000) + 20 * 60 * 60,
  };
  return btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** mock 环境：改密成功后清掉演示账号的待改密标记（真实环境由后端注册表清除）。 */
export function markDemoPasswordChanged(username: string): void {
  const account = findDemoAccount(username);
  if (account) account.mustChangePassword = false;
}

export const DEMO_LOGIN_HINT = 'zhang.wei / demo；newbie / demo 可演示首登改密';
