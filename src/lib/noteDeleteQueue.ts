import { getSession } from './auth';
import { storageRead, storageSet } from './storage';

export interface PendingNoteDelete {
  note_id: string;
  created_at: number;
}

export const PENDING_NOTE_DELETES_STORAGE_KEY = 'cj.pending-note-deletes.v1';

type PendingDeleteStore = Record<string, PendingNoteDelete[]>;

const listeners = new Set<() => void>();
let memoryStore: PendingDeleteStore = {};
let cachedRaw: string | null | undefined;
let cachedStore: PendingDeleteStore = {};
let memoryOnly = false;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseStore(raw: string | null): PendingDeleteStore {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const store: PendingDeleteStore = {};
    for (const [userUuid, value] of Object.entries(parsed)) {
      if (!Array.isArray(value)) continue;
      const seen = new Set<string>();
      const entries: PendingNoteDelete[] = [];
      for (const item of value) {
        if (!isRecord(item)) continue;
        const noteId = item.note_id;
        if (typeof noteId !== 'string' || !noteId || seen.has(noteId)) continue;
        seen.add(noteId);
        const createdAt =
          typeof item.created_at === 'number' && Number.isFinite(item.created_at)
            ? item.created_at
            : 0;
        entries.push({ note_id: noteId, created_at: createdAt });
      }
      if (entries.length) store[userUuid] = entries;
    }
    return store;
  } catch {
    return {};
  }
}

function readStore(): PendingDeleteStore {
  if (memoryOnly) return memoryStore;
  const read = storageRead(PENDING_NOTE_DELETES_STORAGE_KEY);
  if (!read.ok) return memoryStore;
  if (read.value === cachedRaw) return cachedStore;
  cachedRaw = read.value;
  cachedStore = parseStore(read.value);
  memoryStore = cachedStore;
  return cachedStore;
}

function writeStore(next: PendingDeleteStore): void {
  memoryStore = next;
  cachedStore = next;
  const raw = JSON.stringify(next);
  cachedRaw = raw;
  if (!storageSet(PENDING_NOTE_DELETES_STORAGE_KEY, raw)) memoryOnly = true;
  for (const listener of [...listeners]) listener();
}

function resolveUserUuid(userUuid?: string | null): string {
  if (userUuid !== undefined) return userUuid ?? '';
  return getSession()?.user.user_uuid ?? '';
}

export function listPendingNoteDeletes(userUuid?: string | null): PendingNoteDelete[] {
  const user = resolveUserUuid(userUuid);
  if (!user) return [];
  return [...(readStore()[user] ?? [])];
}

export function pendingNoteDeleteIds(userUuid?: string | null): Set<string> {
  return new Set(listPendingNoteDeletes(userUuid).map((entry) => entry.note_id));
}

export function isPendingNoteDelete(noteId: string, userUuid?: string | null): boolean {
  return pendingNoteDeleteIds(userUuid).has(noteId);
}

export function enqueuePendingNoteDelete(noteId: string, userUuid?: string | null): void {
  const user = resolveUserUuid(userUuid);
  if (!user || !noteId) return;
  const store = readStore();
  const entries = store[user] ?? [];
  if (entries.some((entry) => entry.note_id === noteId)) return;
  writeStore({
    ...store,
    [user]: [...entries, { note_id: noteId, created_at: Date.now() }],
  });
}

export function removePendingNoteDelete(noteId: string, userUuid?: string | null): void {
  const user = resolveUserUuid(userUuid);
  if (!user || !noteId) return;
  const store = readStore();
  const entries = store[user];
  if (!entries) return;
  const remaining = entries.filter((entry) => entry.note_id !== noteId);
  if (remaining.length === entries.length) return;
  const next: PendingDeleteStore = { ...store };
  if (remaining.length) next[user] = remaining;
  else delete next[user];
  writeStore(next);
}

export function subscribePendingNoteDeletes(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
