import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { saveSession } from '../auth';
import { ApiError } from '../errors';
import {
  enqueuePendingNoteDelete,
  listPendingNoteDeletes,
} from '../noteDeleteQueue';
import {
  flushPendingNoteDeletes,
  startNoteDelete,
  subscribeNoteDeleteResults,
  type NoteDeleteSyncResult,
} from '../noteDeleteSync';
import type { GraphData, NotePage, NoteSummary } from '../types';

const USER = 'u1';

function summary(noteId: string): NoteSummary {
  return {
    note_id: noteId,
    title: noteId,
    slug: noteId,
    category_path: '工作',
    relative_path: '工作',
    share_root_name: null,
    share_id: null,
    level: 'owner',
    tags: [],
    updated_at: 1,
    version: 1,
  };
}

function setupClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const paneKey = ['notes', 'pane', 'mine', '工作', 'updated', 'desc', 'zh-CN'];
  client.setQueryData(paneKey, {
    pages: [
      {
        items: [summary('n1'), summary('n2')],
        page: 1,
        page_size: 100,
        has_more: false,
      },
    ],
    pageParams: [1],
  });
  client.setQueryData<NotePage>(['notes', 'home', 'recent'], {
    items: [summary('n1'), summary('n2')],
    page: 1,
    page_size: 50,
    has_more: false,
  });
  client.setQueryData<GraphData>(['graph'], {
    notes: [
      {
        note_id: 'n1',
        title: 'n1',
        slug: 'n1',
        category_path: '工作',
        tags: [],
        created_at: 1,
        updated_at: 1,
        links: [],
        files: [],
      },
      {
        note_id: 'n2',
        title: 'n2',
        slug: 'n2',
        category_path: '工作',
        tags: [],
        created_at: 1,
        updated_at: 1,
        links: [],
        files: [],
      },
    ],
  });
  client.setQueryData(['note', 'n1'], { note_id: 'n1', content: '正文' });
  client.setQueryData(['note', 'n2'], { note_id: 'n2', content: '正文' });
  return { client, paneKey };
}

function collectResults(): { results: NoteDeleteSyncResult[]; unsubscribe: () => void } {
  const results: NoteDeleteSyncResult[] = [];
  const unsubscribe = subscribeNoteDeleteResults((result) => results.push(result));
  return { results, unsubscribe };
}

describe('noteDeleteSync', () => {
  beforeEach(() => {
    window.localStorage.clear();
    saveSession({
      accessToken: 'access',
      idToken: 'id',
      expiresAt: Date.now() + 60_000,
      user: { user_uuid: USER, username: 'tester', role: 'user' },
    });
    vi.restoreAllMocks();
  });

  it('removes the note locally before the background DELETE resolves', async () => {
    const { client, paneKey } = setupClient();
    let resolveDelete: (() => void) | undefined;
    const deleteSpy = vi.spyOn(api, 'deleteNote').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );
    const { results, unsubscribe } = collectResults();

    startNoteDelete(client, 'n1', USER);

    expect(listPendingNoteDeletes(USER).map((entry) => entry.note_id)).toEqual(['n1']);
    const pane = client.getQueryData<{ pages: NotePage[] }>(paneKey);
    expect(pane?.pages[0].items.map((item) => item.note_id)).toEqual(['n2']);
    expect(client.getQueryData<NotePage>(['notes', 'home', 'recent'])?.items.map((item) => item.note_id)).toEqual(['n2']);
    expect(client.getQueryData<GraphData>(['graph'])?.notes.map((note) => note.note_id)).toEqual(['n2']);
    expect(client.getQueryData(['note', 'n1'])).toBeUndefined();
    expect(deleteSpy).toHaveBeenCalledWith('n1');
    expect(results).toEqual([]);

    resolveDelete?.();
    await flushPendingNoteDeletes(client, USER);

    expect(listPendingNoteDeletes(USER)).toEqual([]);
    expect(results).toEqual([{ type: 'success', note_id: 'n1' }]);
    unsubscribe();
  });

  it('treats 404 and already-deleted 409 as success', async () => {
    const { client } = setupClient();
    const deleteSpy = vi
      .spyOn(api, 'deleteNote')
      .mockRejectedValueOnce(new ApiError(404, '笔记不存在或已删除', 'NOTE_NOT_FOUND'))
      .mockRejectedValueOnce(new ApiError(409, '笔记已被删除，无法继续操作'));
    const { results, unsubscribe } = collectResults();

    enqueuePendingNoteDelete('n1', USER);
    enqueuePendingNoteDelete('n2', USER);
    const result = await flushPendingNoteDeletes(client, USER);

    expect(result.retrying).toBe(false);
    expect(deleteSpy).toHaveBeenCalledTimes(2);
    expect(listPendingNoteDeletes(USER)).toEqual([]);
    expect(results.map((item) => item.type)).toEqual(['success', 'success']);
    unsubscribe();
  });

  it('keeps the queue for retryable network failures and succeeds on retry', async () => {
    const { client } = setupClient();
    const deleteSpy = vi
      .spyOn(api, 'deleteNote')
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(undefined);
    const { results, unsubscribe } = collectResults();

    enqueuePendingNoteDelete('n1', USER);
    const first = await flushPendingNoteDeletes(client, USER);
    expect(first.retrying).toBe(true);
    expect(listPendingNoteDeletes(USER).map((entry) => entry.note_id)).toEqual(['n1']);
    expect(results).toEqual([]);

    const second = await flushPendingNoteDeletes(client, USER);
    expect(second.retrying).toBe(false);
    expect(deleteSpy).toHaveBeenCalledTimes(2);
    expect(listPendingNoteDeletes(USER)).toEqual([]);
    expect(results).toEqual([{ type: 'success', note_id: 'n1' }]);
    unsubscribe();
  });

  it('restores caches and reports permanent failures', async () => {
    const { client } = setupClient();
    vi.spyOn(api, 'deleteNote').mockRejectedValue(
      new ApiError(412, '笔记已被他人修改，请处理冲突后再保存', 'NOTE_CONFLICT'),
    );
    const { results, unsubscribe } = collectResults();

    enqueuePendingNoteDelete('n1', USER);
    const result = await flushPendingNoteDeletes(client, USER);

    expect(result.retrying).toBe(false);
    expect(listPendingNoteDeletes(USER)).toEqual([]);
    expect(results).toEqual([
      { type: 'failed', note_id: 'n1', message: '笔记已被他人修改，请处理冲突后再保存' },
    ]);
    const noteQueries = client.getQueryCache().findAll({ queryKey: ['notes'] });
    expect(noteQueries.length).toBeGreaterThan(0);
    expect(noteQueries.every((query) => query.state.isInvalidated)).toBe(true);
    expect(client.getQueryCache().find({ queryKey: ['note', 'n1'] })?.state.isInvalidated).toBe(true);
    unsubscribe();
  });

  it('dedupes concurrent flush calls for the same note', async () => {
    const { client } = setupClient();
    const resolvers: Array<() => void> = [];
    const deleteSpy = vi.spyOn(api, 'deleteNote').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const { unsubscribe } = collectResults();

    enqueuePendingNoteDelete('n1', USER);
    const first = flushPendingNoteDeletes(client, USER);
    const second = flushPendingNoteDeletes(client, USER);
    expect(deleteSpy).toHaveBeenCalledTimes(1);

    resolvers[0]?.();
    await Promise.all([first, second]);

    expect(listPendingNoteDeletes(USER)).toEqual([]);
    unsubscribe();
  });
});
