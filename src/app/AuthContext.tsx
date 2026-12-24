import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useRealApi } from '../lib/config';
import { ApiError } from '../lib/errors';
import * as authLib from '../lib/auth';
import type { AuthSession } from '../lib/auth';

interface AuthContextValue {
  session: AuthSession | null;
  signIn: (username: string, password: string) => Promise<AuthSession>;
  signOut: () => void;
  changePassword: (previous: string, proposed: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<AuthSession | null>(() => authLib.getSession());
  const sessionRef = useRef<AuthSession | null>(session);
  const replaceSession = useCallback(
    (next: AuthSession | null) => {
      const prevUser = sessionRef.current?.user.user_uuid ?? null;
      const nextUser = next?.user.user_uuid ?? null;
      // 查询缓存键不含用户身份：切换账号（含其他标签页登录）时必须整体清空，
      // 否则新账号会在 staleTime 内直接渲染上一账号的列表 / 正文 / 图谱缓存。
      if (prevUser !== nextUser) queryClient.clear();
      sessionRef.current = next;
      setSession(next);
    },
    [queryClient],
  );

  useEffect(() => {
    void authLib.refreshIfNeeded();
    const onSession = (event: Event) => {
      const next = (event as CustomEvent<AuthSession>).detail;
      if (next) replaceSession(next);
    };
    // 其他标签页续期或退出时同步本页登录态。
    const onStorage = (event: StorageEvent) => {
      if (event.key !== authLib.AUTH_STORAGE_KEY) return;
      replaceSession(authLib.reloadSessionFromStorage());
    };
    window.addEventListener('cloudjian:session', onSession);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('cloudjian:session', onSession);
      window.removeEventListener('storage', onStorage);
    };
  }, [replaceSession]);

  // 页面长时间不发请求时也在 AccessToken 到期前主动续期，避免隔天打开就重登。
  useEffect(() => {
    if (!session?.refreshToken) return undefined;
    const remaining = session.expiresAt - Date.now();
    if (remaining <= 60_000) {
      void authLib.refreshSession();
      return undefined;
    }
    const id = window.setTimeout(
      () => void authLib.refreshSession(),
      Math.max(1_000, remaining - 5 * 60_000),
    );
    return () => window.clearTimeout(id);
  }, [session?.expiresAt, session?.refreshToken]);

  const signIn = useCallback(async (username: string, password: string) => {
    let next = await authLib.signIn(username, password);
    // 首登/重置后待改密由注册表驱动：登录后探一次接口，428 就直接进改密页，
    // 不先渲染工作台（真实接口才有该语义，mock 由演示账号标记）。
    if (useRealApi) {
      try {
        await api.getProfile();
      } catch (err) {
        if (err instanceof ApiError && err.status === 428) {
          next = { ...next, mustChangePassword: true };
          authLib.saveSession(next);
        } else if (err instanceof ApiError && err.status === 401) {
          // 刚拿到的 Token 仍被判失效：不要落一个僵尸会话
          throw err;
        }
      }
    }
    replaceSession(next);
    return next;
  }, [replaceSession]);

  const signOut = useCallback(() => {
    authLib.signOut();
    // 主动登出无条件清空内存查询缓存；本地草稿 / 最近搜索按账号命名空间隔离，不会串号。
    queryClient.clear();
    sessionRef.current = null;
    setSession(null);
  }, [queryClient]);

  const changePassword = useCallback(
    async (previous: string, proposed: string) => {
      await api.changePassword(previous, proposed);
      // mock 环境没有注册表，本地清待改密标记；真实环境由后端回写。
      await authLib.markDemoPasswordChanged(session?.user.username ?? '');
    },
    [session],
  );

  const value = useMemo(
    () => ({ session, signIn, signOut, changePassword }),
    [session, signIn, signOut, changePassword],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

/** 允许在无 AuthProvider 的独立组件测试中读取会话（仅用于纯展示辅助 hook）。 */
export function useOptionalAuth() {
  return useContext(AuthContext);
}

export function RequireAuth() {
  const { session } = useAuth();
  const location = useLocation();
  if (!session) {
    const redirect = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(redirect)}`} replace />;
  }
  // 首登/重置后未改密：除改密页外一律拦回，不能跳过
  if (session.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }
  return <Outlet />;
}

export function RequireAdmin() {
  const { session } = useAuth();
  if (session?.user.role !== 'admin') {
    return <Navigate to="/403" replace state={{ reason: '需要管理员权限' }} />;
  }
  return <Outlet />;
}
