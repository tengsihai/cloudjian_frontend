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

function storageKey(noteId: string): string {
  return `${KEY_PREFIX}${noteId}`;
}

function newLocalId(): string {
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `local-${id}`;
}

export function createLocalNote(categoryPath: string, shareId: string | null): LocalNewNote {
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
  writeLocalNote(draft);
  return draft;
}

export function readLocalNote(noteId: string): LocalNewNote | null {
  try {
    const raw = localStorage.getItem(storageKey(noteId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalNewNote;
    return parsed && parsed.note_id === noteId ? parsed : null;
  } catch {
    return null;
  }
}

export function writeLocalNote(draft: LocalNewNote): void {
  try {
    localStorage.setItem(storageKey(draft.note_id), JSON.stringify({ ...draft, updated_at: Date.now() }));
  } catch {
    // 本地缓存写满或隐私模式：不阻断编辑，后端保存仍会尝试。
  }
}

export function removeLocalNote(noteId: string): void {
  try {
    localStorage.removeItem(storageKey(noteId));
  } catch {
    // ignore
  }
}

export function listLocalNotes(): LocalNewNote[] {
  const drafts: LocalNewNote[] = [];
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(KEY_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as LocalNewNote;
      if (!parsed?.note_id?.startsWith('local-')) continue;
      if (!parsed.title.trim() && !parsed.content.trim()) continue;
      drafts.push(parsed);
    }
  } catch {
    return drafts;
  }
  return drafts.sort((a, b) => b.updated_at - a.updated_at);
}
