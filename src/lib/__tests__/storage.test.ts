import { afterEach, describe, expect, it } from 'vitest';
import {
  storageEntries,
  storageGet,
  storageRead,
  storageRemove,
  storageSet,
} from '../storage';

const localDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');

function restoreLocalStorage() {
  if (localDescriptor) Object.defineProperty(window, 'localStorage', localDescriptor);
  else delete (window as unknown as { localStorage?: Storage }).localStorage;
}

function blockLocalStorage() {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('Storage is disabled', 'SecurityError');
    },
  });
}

afterEach(() => {
  restoreLocalStorage();
  try {
    window.localStorage.clear();
  } catch {
    // ignore
  }
});

describe('safe storage wrapper', () => {
  it('reads, writes, lists and removes values when storage works', () => {
    expect(storageSet('test.key', 'value')).toBe(true);
    expect(storageRead('test.key')).toEqual({ ok: true, value: 'value' });
    expect(storageGet('test.key')).toBe('value');
    expect(storageEntries()).toContainEqual(['test.key', 'value']);
    expect(storageRemove('test.key')).toBe(true);
    expect(storageGet('test.key')).toBeNull();
  });

  it('supports session storage separately', () => {
    storageSet('session.key', '1', 'session');
    expect(storageGet('session.key', 'session')).toBe('1');
    expect(storageGet('session.key')).toBeNull();
    storageRemove('session.key', 'session');
  });

  it('degrades safely when accessing localStorage throws', () => {
    blockLocalStorage();
    expect(storageRead('any')).toEqual({ ok: false, value: null });
    expect(storageGet('any')).toBeNull();
    expect(storageSet('any', '1')).toBe(false);
    expect(storageRemove('any')).toBe(false);
    expect(storageEntries()).toEqual([]);
  });

  it('returns false instead of throwing when setItem hits quota', () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        length: 0,
        clear: () => {},
        getItem: () => null,
        key: () => null,
        removeItem: () => {},
        setItem: () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        },
      },
    });
    expect(() => storageSet('quota.key', 'x')).not.toThrow();
    expect(storageSet('quota.key', 'x')).toBe(false);
  });
});
