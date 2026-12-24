import type { QueryClient } from '@tanstack/react-query';
import { api } from './api';
import { getSession } from './auth';
import { ApiError } from './errors';
import { localize } from './i18n';
import {
  applyNoteDeleteLocally,
  invalidateNoteCachesAfterDeleteFailure,
  syncNoteCachesAfterDelete,
} from './noteCache';
import {
  enqueuePendingNoteDelete,
  listPendingNoteDeletes,
  removePendingNoteDelete,
} from './noteDeleteQueue';

export type NoteDeleteSyncResult =
  | { type: 'success'; note_id: string }
  | { type: 'failed'; note_id: string; message: string };

type SyncOutcome = 'success' | 'retry' | 'failed';

const resultListeners = new Set<(result: NoteDeleteSyncResult) => void>();
const inFlight = new Map<string, Promise<SyncOutcome>>();

function currentUserUuid(): string {
  return getSession()?.user.user_uuid ?? '';
}

function resolveUserUuid(userUuid?: string | null): string {
  if (userUuid !== undefined) return userUuid ?? '';
  return currentUserUuid();
}

export function subscribeNoteDeleteResults(
  listener: (result: NoteDeleteSyncResult) => void,
): () => void {
  resultListeners.add(listener);
  return () => {
    resultListeners.delete(listener);
  };
}

function emitResult(result: NoteDeleteSyncResult): void {
  for (const listener of [...resultListeners]) listener(result);
}

function isAlreadyDeletedError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  if (err.status === 404) return true;
  if (err.status !== 409) return false;
  return err.code === 'DELETE_CONFLICT' || err.message.includes('已被删除');
}

function isRetryableError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return (
    err.status >= 500 ||
    err.status === 401 ||
    err.status === 408 ||
    err.status === 409 ||
    err.status === 428 ||
    err.status === 429
  );
}

function deleteErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return localize(err.message);
  return localize('请求失败，请稍后重试');
}

function finishSuccess(queryClient: QueryClient, userUuid: string, noteId: string): void {
  removePendingNoteDelete(noteId, userUuid);
  if (currentUserUuid() !== userUuid) return;
  syncNoteCachesAfterDelete(queryClient, noteId);
  emitResult({ type: 'success', note_id: noteId });
}

async function deleteOne(
  queryClient: QueryClient,
  userUuid: string,
  noteId: string,
): Promise<SyncOutcome> {
  try {
    await api.deleteNote(noteId);
    finishSuccess(queryClient, userUuid, noteId);
    return 'success';
  } catch (err) {
    if (isAlreadyDeletedError(err)) {
      finishSuccess(queryClient, userUuid, noteId);
      return 'success';
    }
    if (isRetryableError(err)) return 'retry';
    removePendingNoteDelete(noteId, userUuid);
    if (currentUserUuid() === userUuid) {
      invalidateNoteCachesAfterDeleteFailure(queryClient, noteId);
      emitResult({ type: 'failed', note_id: noteId, message: deleteErrorMessage(err) });
    }
    return 'failed';
  }
}

function syncOne(queryClient: QueryClient, userUuid: string, noteId: string): Promise<SyncOutcome> {
  const key = `${userUuid}\u0000${noteId}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const task = (async (): Promise<SyncOutcome> => {
    try {
      return await deleteOne(queryClient, userUuid, noteId);
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, task);
  return task;
}

export async function flushPendingNoteDeletes(
  queryClient: QueryClient,
  userUuid?: string | null,
): Promise<{ retrying: boolean }> {
  const user = resolveUserUuid(userUuid);
  if (!user) return { retrying: false };
  const entries = listPendingNoteDeletes(user);
  if (!entries.length) return { retrying: false };
  let retrying = false;
  await Promise.all(
    entries.map(async (entry) => {
      const outcome = await syncOne(queryClient, user, entry.note_id);
      if (outcome === 'retry') retrying = true;
    }),
  );
  return { retrying };
}

/** 本地乐观删除：立即更新缓存并写入待同步队列，后台再调用 DELETE 接口。 */
export function startNoteDelete(
  queryClient: QueryClient,
  noteId: string,
  userUuid?: string | null,
): void {
  const user = resolveUserUuid(userUuid);
  applyNoteDeleteLocally(queryClient, noteId);
  if (!user) return;
  enqueuePendingNoteDelete(noteId, user);
  void flushPendingNoteDeletes(queryClient, user).catch(() => undefined);
}
