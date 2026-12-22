/**
 * 浏览器本地存储的容错封装。
 *
 * 隐私模式、禁用 Cookie / 存储或配额写满时，`localStorage` / `sessionStorage`
 * 的读取、写入甚至属性访问都可能抛错。页面里的本地记忆统一走这里，失败时
 * 降级为「读不到 / 不持久化」，不把异常抛到渲染层导致白屏。
 */

export type StorageKind = 'local' | 'session';

export interface StorageReadResult {
  ok: boolean;
  value: string | null;
}

function getStorage(kind: StorageKind): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

/** 读取并区分「存储不可用」与「键不存在」：ok=false 表示存储本身不可访问。 */
export function storageRead(key: string, kind: StorageKind = 'local'): StorageReadResult {
  const store = getStorage(kind);
  if (!store) return { ok: false, value: null };
  try {
    return { ok: true, value: store.getItem(key) };
  } catch {
    return { ok: false, value: null };
  }
}

export function storageGet(key: string, kind: StorageKind = 'local'): string | null {
  return storageRead(key, kind).value;
}

export function storageSet(key: string, value: string, kind: StorageKind = 'local'): boolean {
  const store = getStorage(kind);
  if (!store) return false;
  try {
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function storageRemove(key: string, kind: StorageKind = 'local'): boolean {
  const store = getStorage(kind);
  if (!store) return false;
  try {
    store.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** 列出存储中的全部键值；存储不可用或遍历中途抛错时返回已收集的部分。 */
export function storageEntries(kind: StorageKind = 'local'): Array<[string, string]> {
  const store = getStorage(kind);
  if (!store) return [];
  const entries: Array<[string, string]> = [];
  try {
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key === null) continue;
      const value = store.getItem(key);
      if (value !== null) entries.push([key, value]);
    }
  } catch {
    // 存储被禁用 / 遍历失败：返回已读到的部分。
  }
  return entries;
}
