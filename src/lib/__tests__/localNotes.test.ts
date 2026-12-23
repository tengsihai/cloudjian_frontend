import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanupLegacyDrafts,
  createLocalNote,
  draftStorageKey,
  listLocalNotes,
  readLocalNote,
  removeLocalNote,
  writeLocalNote,
} from '../localNotes';

const localDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');

function restoreLocalStorage() {
  if (localDescriptor) Object.defineProperty(window, 'localStorage', localDescriptor);
  else delete (window as unknown as { localStorage?: Storage }).localStorage;
}

beforeEach(() => {
  restoreLocalStorage();
  window.localStorage.clear();
});

afterEach(() => {
  restoreLocalStorage();
});

describe('localNotes', () => {
  it('creates, reads, updates, lists and removes local new notes', () => {
    const draft = createLocalNote('u-1', '工作', 'share-1');
    expect(draft.note_id.startsWith('local-')).toBe(true);
    expect(readLocalNote('u-1', draft.note_id)).toMatchObject({
      note_id: draft.note_id,
      category_path: '工作',
      share_id: 'share-1',
    });

    writeLocalNote('u-1', { ...draft, title: '草稿标题', content: '正文' });
    expect(readLocalNote('u-1', draft.note_id)?.title).toBe('草稿标题');
    expect(listLocalNotes('u-1').map((item) => item.note_id)).toEqual([draft.note_id]);
    expect(listLocalNotes('u-2')).toEqual([]);

    removeLocalNote('u-1', draft.note_id);
    expect(readLocalNote('u-1', draft.note_id)).toBeNull();
  });

  it('isolates draft keys by encoded user uuid', () => {
    expect(draftStorageKey('u/1', 'n-1')).toBe('cloudjian.draft.u%2F1.n-1');
    window.localStorage.setItem('cloudjian.newnote.u-1.bad', '{not-json');
    expect(listLocalNotes('u-1')).toEqual([]);
  });

  it('cleans up legacy global drafts while keeping account-scoped keys', () => {
    const draft = createLocalNote('u-1', '工作', null);
    const newKey = `cloudjian.newnote.u-1.${draft.note_id}`;
    const oldKey = draftStorageKey('u-1', 'n-1');
    window.localStorage.setItem('cloudjian.newnote.local-old', JSON.stringify({ ...draft, note_id: 'local-old' }));
    window.localStorage.setItem('cloudjian.draft.n-1', '{"title":"旧草稿"}');
    window.localStorage.setItem(oldKey, '{"title":"新草稿"}');
    window.localStorage.setItem('cloudjian.search.recent', '["旧搜索"]');

    cleanupLegacyDrafts();

    expect(window.localStorage.getItem('cloudjian.newnote.local-old')).toBeNull();
    expect(window.localStorage.getItem('cloudjian.draft.n-1')).toBeNull();
    expect(window.localStorage.getItem(oldKey)).toBe('{"title":"新草稿"}');
    expect(window.localStorage.getItem(newKey)).not.toBeNull();
    expect(window.localStorage.getItem('cloudjian.search.recent')).toBe('["旧搜索"]');
  });

  it('does not throw when localStorage is blocked', () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Storage is disabled', 'SecurityError');
      },
    });
    expect(() => createLocalNote('u-1', '工作', null)).not.toThrow();
    expect(readLocalNote('u-1', 'local-missing')).toBeNull();
    expect(() => writeLocalNote('u-1', createLocalNote('u-2', '工作', null))).not.toThrow();
    expect(listLocalNotes('u-1')).toEqual([]);
    expect(() => removeLocalNote('u-1', 'local-missing')).not.toThrow();
    expect(() => cleanupLegacyDrafts()).not.toThrow();
  });
});
