import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '../auth';

const session: AuthSession = {
  accessToken: 'access',
  idToken: 'id',
  refreshToken: 'refresh',
  expiresAt: Date.now() + 60 * 60 * 1000,
  user: { user_uuid: 'u1', username: 'zhang.wei', role: 'admin' },
};

async function loadAuth() {
  vi.resetModules();
  return import('../auth');
}

function failWrites() {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota exceeded');
  });
}

describe('safeLoginRedirect', () => {
  it('only allows same-origin absolute paths', async () => {
    const { safeLoginRedirect } = await loadAuth();
    expect(safeLoginRedirect('/notes?x=1#h')).toBe('/notes?x=1#h');
    expect(safeLoginRedirect('/')).toBe('/');
    for (const bad of [
      null,
      '',
      'notes',
      '//evil.com',
      '/\\evil.com',
      '/..//evil.com',
      '/a/%2e%2e//evil.com',
      'https://evil.com',
      'javascript:alert(1)',
      '/\t/evil.com',
      '/\n/evil.com',
    ]) {
      expect(safeLoginRedirect(bad)).toBe('/notes');
    }
  });
});

describe('reloadSessionFromStorage', () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it('syncs logout from another tab after falling back to a memory-only session', async () => {
    const auth = await loadAuth();
    failWrites();
    auth.saveSession(session);
    vi.restoreAllMocks();
    expect(auth.getSession()).toEqual(session);

    // 其他标签页退出（存储无该键）触发 storage 事件 → 重读存储得到 null。
    expect(auth.reloadSessionFromStorage()).toBeNull();
    expect(auth.getSession()).toBeNull();
  });

  it('keeps the memory session when storage is still unreadable', async () => {
    const auth = await loadAuth();
    failWrites();
    auth.saveSession(session);
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(auth.reloadSessionFromStorage()).toEqual(session);
  });

  it('adopts the session another tab wrote and leaves memory-only mode', async () => {
    const auth = await loadAuth();
    failWrites();
    auth.saveSession(session);
    vi.restoreAllMocks();
    const next = { ...session, accessToken: 'next-access', expiresAt: session.expiresAt + 1000 };
    window.localStorage.setItem(auth.AUTH_STORAGE_KEY, JSON.stringify(next));

    expect(auth.reloadSessionFromStorage()).toEqual(next);

    const later = { ...next, accessToken: 'later-access' };
    auth.saveSession(later);
    expect(JSON.parse(window.localStorage.getItem(auth.AUTH_STORAGE_KEY) ?? 'null')).toEqual(later);
  });
});
