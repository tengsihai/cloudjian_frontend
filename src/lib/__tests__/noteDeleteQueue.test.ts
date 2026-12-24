import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PENDING_NOTE_DELETES_STORAGE_KEY,
  enqueuePendingNoteDelete,
  isPendingNoteDelete,
  listPendingNoteDeletes,
  pendingNoteDeleteIds,
  removePendingNoteDelete,
  subscribePendingNoteDeletes,
} from '../noteDeleteQueue';

describe('noteDeleteQueue', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('queues deletes per user, dedupes and removes', () => {
    const listener = vi.fn();
    const unsubscribe = subscribePendingNoteDeletes(listener);

    enqueuePendingNoteDelete('n1', 'u1');
    enqueuePendingNoteDelete('n1', 'u1');
    enqueuePendingNoteDelete('n2', 'u1');
    enqueuePendingNoteDelete('n3', 'u2');

    expect(listPendingNoteDeletes('u1').map((entry) => entry.note_id)).toEqual(['n1', 'n2']);
    expect(listPendingNoteDeletes('u2').map((entry) => entry.note_id)).toEqual(['n3']);
    expect(isPendingNoteDelete('n2', 'u1')).toBe(true);
    expect(isPendingNoteDelete('n2', 'u2')).toBe(false);
    expect(pendingNoteDeleteIds('u1')).toEqual(new Set(['n1', 'n2']));
    expect(listener).toHaveBeenCalledTimes(3);

    removePendingNoteDelete('n1', 'u1');
    expect(listPendingNoteDeletes('u1').map((entry) => entry.note_id)).toEqual(['n2']);
    expect(listener).toHaveBeenCalledTimes(4);

    unsubscribe();
    removePendingNoteDelete('n2', 'u1');
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('persists entries under the account key in localStorage', () => {
    enqueuePendingNoteDelete('n1', 'u1');

    const raw = window.localStorage.getItem(PENDING_NOTE_DELETES_STORAGE_KEY);
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw ?? '{}') as Record<string, Array<{ note_id: string }>>;
    expect(parsed.u1.map((entry) => entry.note_id)).toEqual(['n1']);
  });

  it('ignores malformed storage and entries without a note id', () => {
    window.localStorage.setItem(PENDING_NOTE_DELETES_STORAGE_KEY, '{broken');
    expect(listPendingNoteDeletes('u1')).toEqual([]);

    window.localStorage.setItem(
      PENDING_NOTE_DELETES_STORAGE_KEY,
      JSON.stringify({ u1: [{ note_id: 'n1' }, { note_id: '' }, null, { other: 1 }] }),
    );
    expect(listPendingNoteDeletes('u1').map((entry) => entry.note_id)).toEqual(['n1']);
  });

  it('returns an empty list when no account is logged in', () => {
    enqueuePendingNoteDelete('n1', '');
    expect(listPendingNoteDeletes('')).toEqual([]);
    expect(pendingNoteDeleteIds('')).toEqual(new Set());
  });
});
