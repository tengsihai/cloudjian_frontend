/** 尚未写入后端的新笔记草稿，只存在浏览器本地。 */

export interface LocalNewNote {
  note_id: string;
  category_path: string;
  share_id: string | null;
  title: string;
  content: string;
  tags: string[];
  created_at: number;
  updated_at: number;
}

const KEY_PREFIX = 'cloudjian.newnote.';

export function isLocalNoteId(noteId: string): boolean {
  return noteId.startsWith('local-');
}

function userScope(userUuid: string): string {
  return encodeURIComponent(userUuid || 'anonymous');
}

function storageKey(userUuid: string, noteId: string): string {
  return `${KEY_PREFIX}${userScope(userUuid)}.${noteId}`;
}

/** 已有笔记的本地未保存草稿键：按登录账号隔离，切换账号后不会读到上一账号的草稿。 */
export function draftStorageKey(userUuid: string, noteId: string): string {
  return `cloudjian.draft.${userScope(userUuid)}.${noteId}`;
}

function newLocalId(): string {
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `local-${id}`;
}

export function createLocalNote(userUuid: string, categoryPath: string, shareId: string | null): LocalNewNote {
  const now = Date.now();
  const draft: LocalNewNote = {
    note_id: newLocalId(),
    category_path: categoryPath,
    share_id: shareId || null,
    title: '',
    content: '',
    tags: [],
    created_at: now,
    updated_at: now,
  };
  writeLocalNote(userUuid, draft);
  return draft;
}

export function readLocalNote(userUuid: string, noteId: string): LocalNewNote | null {
  try {
    const raw = localStorage.getItem(storageKey(userUuid, noteId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalNewNote;
    return parsed && parsed.note_id === noteId ? parsed : null;
  } catch {
    return null;
  }
}

export function writeLocalNote(userUuid: string, draft: LocalNewNote): void {
  try {
    localStorage.setItem(storageKey(userUuid, draft.note_id), JSON.stringify({ ...draft, updated_at: Date.now() }));
  } catch {
    // 本地缓存写满或隐私模式：不阻断编辑，后端保存仍会尝试。
  }
}

export function removeLocalNote(userUuid: string, noteId: string): void {
  try {
    localStorage.removeItem(storageKey(userUuid, noteId));
  } catch {
    // ignore
  }
}

export function listLocalNotes(userUuid: string): LocalNewNote[] {
  const drafts: LocalNewNote[] = [];
  const prefix = `${KEY_PREFIX}${userScope(userUuid)}.`;
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as LocalNewNote;
      if (!parsed?.note_id?.startsWith('local-')) continue;
      // 只读取严格属于当前账号命名空间的键，忽略旧版全局草稿与异常键。
      if (key !== storageKey(userUuid, parsed.note_id)) continue;
      if (!parsed.title.trim() && !parsed.content.trim()) continue;
      drafts.push(parsed);
    }
  } catch {
    return drafts;
  }
  return drafts.sort((a, b) => b.updated_at - a.updated_at);
}
