import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import {
  snippetFromContent,
  syncNoteCachesAfterDelete,
  syncNoteCachesAfterSave,
  type SavedNoteSnapshot,
} from '../noteCache';
import type { DirItem, GraphData, NotePage, NoteSummary } from '../types';

function summary(noteId: string, overrides: Partial<NoteSummary> = {}): NoteSummary {
  return {
    note_id: noteId,
    title: '旧标题',
    slug: `note-${noteId}`,
    category_path: '工作',
    relative_path: '工作',
    share_root_name: null,
    share_id: null,
    level: 'owner',
    tags: ['旧标签'],
    updated_at: 1,
    version: 1,
    ...overrides,
  };
}

function snapshot(overrides: Partial<SavedNoteSnapshot> = {}): SavedNoteSnapshot {
  return {
    title: '新标题',
    content: '正文内容',
    tags: ['新标签'],
    version: 2,
    updated_at: 200,
    ...overrides,
  };
}

function setupClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const paneQueryKey = ['notes', 'pane', 'mine', '工作', 'updated', 'desc', 'zh-CN'];
  client.setQueryData(paneQueryKey, {
    pages: [
      {
        items: [summary('n1'), summary('n2', { title: '其他笔记' })],
        page: 1,
        page_size: 100,
        has_more: false,
      },
    ],
    pageParams: [1],
  });
  client.setQueryData<NotePage>(['notes', 'home', 'recent'], {
    items: [summary('n1', { snippet: '旧摘要' }), summary('n2', { title: '其他笔记' })],
    page: 1,
    page_size: 50,
    has_more: false,
  });
  const dirs: DirItem[] = [
    {
      path: '工作/note-n1.md',
      relative_path: '工作/note-n1.md',
      share_root_name: null,
      share_id: null,
      owner_name: null,
      level: 'owner',
      name: 'note-n1.md',
      title: '旧标题',
      type: 'note',
      note_id: 'n1',
      updated_at: 1,
      has_children: false,
    },
    {
      path: '工作/子目录',
      relative_path: '工作/子目录',
      share_root_name: null,
      share_id: null,
      owner_name: null,
      level: 'owner',
      name: '子目录',
      title: null,
      type: 'dir',
      note_id: null,
      updated_at: 1,
      has_children: false,
    },
  ];
  client.setQueryData(['dirs', 'mine', 'me', '', 'updated', 'desc'], { items: dirs });
  client.setQueryData(['dirs', 'stats', '工作'], ['工作']);
  client.setQueryData<GraphData>(['graph'], {
    notes: [
      {
        note_id: 'n1',
        title: '旧标题',
        slug: 'note-n1',
        category_path: '工作',
        tags: ['旧标签'],
        created_at: 1,
        updated_at: 1,
        links: [],
        files: [],
      },
      {
        note_id: 'n2',
        title: '其他笔记',
        slug: 'note-n2',
        category_path: '工作',
        tags: [],
        created_at: 1,
        updated_at: 1,
        links: [],
        files: [],
      },
    ],
  });
  return { client, paneQueryKey };
}

describe('syncNoteCachesAfterSave', () => {
  it('patches cached note lists, dirs and graph without touching other notes', () => {
    const { client, paneQueryKey } = setupClient();
    const { graphLinksChanged } = syncNoteCachesAfterSave(client, 'n1', snapshot());

    expect(graphLinksChanged).toBe(false);

    const pane = client.getQueryData<{ pages: NotePage[] }>(paneQueryKey);
    expect(pane?.pages[0].items[0]).toMatchObject({
      title: '新标题',
      tags: ['新标签'],
      version: 2,
      updated_at: 200,
    });
    expect(pane?.pages[0].items[1].title).toBe('其他笔记');

    const recent = client.getQueryData<NotePage>(['notes', 'home', 'recent']);
    expect(recent?.items[0].snippet).toBe('正文内容');
    expect(recent?.items[1].title).toBe('其他笔记');

    const dirs = client.getQueryData<{ items: DirItem[] }>(['dirs', 'mine', 'me', '', 'updated', 'desc']);
    expect(dirs?.items[0]).toMatchObject({ title: '新标题', updated_at: 200 });
    expect(dirs?.items[1].name).toBe('子目录');
    expect(client.getQueryData(['dirs', 'stats', '工作'])).toEqual(['工作']);

    const graph = client.getQueryData<GraphData>(['graph']);
    expect(graph?.notes[0]).toMatchObject({
      title: '新标题',
      tags: ['新标签'],
      updated_at: 200,
      links: [],
    });
    expect(graph?.notes[1].title).toBe('其他笔记');
  });

  it('reports link and attachment changes so callers can refresh the graph', () => {
    const { client } = setupClient();
    expect(syncNoteCachesAfterSave(client, 'n1', snapshot({ content: '普通正文' })).graphLinksChanged).toBe(false);
    expect(
      syncNoteCachesAfterSave(client, 'n1', snapshot({ content: '引用 [[其他笔记]]' })).graphLinksChanged,
    ).toBe(true);

    const graph = client.getQueryData<GraphData>(['graph']);
    expect(graph?.notes[0].links).toEqual(['其他笔记']);

    expect(
      syncNoteCachesAfterSave(client, 'n1', snapshot({ content: '附件 [f](/files/file-1)' })).graphLinksChanged,
    ).toBe(true);
    expect(client.getQueryData<GraphData>(['graph'])?.notes[0].files).toEqual(['file-1']);
  });

  it('keeps backend NFC/casefold links stable on save (no graph refetch loop)', () => {
    const { client } = setupClient();
    const graph = client.getQueryData<GraphData>(['graph'])!;
    graph.notes[0] = { ...graph.notes[0], links: ['é', 'ß'] };
    client.setQueryData(['graph'], graph);

    const { graphLinksChanged } = syncNoteCachesAfterSave(
      client,
      'n1',
      snapshot({ content: '引用 [[e\u0301]] [[ß]] [[ss]]' }),
    );
    expect(graphLinksChanged).toBe(false);
    expect(client.getQueryData<GraphData>(['graph'])?.notes[0].links).toEqual(['é', 'ß']);
  });

  it('handles missing graph cache gracefully', () => {
    const client = new QueryClient();
    expect(syncNoteCachesAfterSave(client, 'n1', snapshot()).graphLinksChanged).toBe(false);
  });

  it('moves a saved note to the top of updated-desc lists', () => {
    const { client, paneQueryKey } = setupClient();
    syncNoteCachesAfterSave(client, 'n2', snapshot({ title: '其他笔记', updated_at: 200 }));

    const pane = client.getQueryData<{ pages: NotePage[] }>(paneQueryKey);
    expect(pane?.pages[0].items.map((item) => item.note_id)).toEqual(['n2', 'n1']);
    expect(pane?.pages[0].items[0].updated_at).toBe(200);

    const recent = client.getQueryData<NotePage>(['notes', 'home', 'recent']);
    expect(recent?.items.map((item) => item.note_id)).toEqual(['n2', 'n1']);
  });

  it('reorders across pages while preserving page sizes', () => {
    const client = new QueryClient();
    const key = ['notes', 'pane', 'mine', '工作', 'updated', 'desc', 'zh-CN'];
    client.setQueryData(key, {
      pages: [
        {
          items: [summary('a', { updated_at: 300 }), summary('b', { updated_at: 200 })],
          page: 1,
          page_size: 2,
          has_more: true,
        },
        { items: [summary('c', { updated_at: 100 })], page: 2, page_size: 2, has_more: false },
      ],
      pageParams: [1, 2],
    });

    syncNoteCachesAfterSave(client, 'c', snapshot({ updated_at: 400 }));

    const pane = client.getQueryData<{ pages: NotePage[] }>(key);
    expect(pane?.pages[0].items.map((item) => item.note_id)).toEqual(['c', 'a']);
    expect(pane?.pages[1].items.map((item) => item.note_id)).toEqual(['b']);
  });

  it('keeps non-updated sorts in place', () => {
    const client = new QueryClient();
    const key = ['notes', 'pane', 'mine', '工作', 'name', 'asc', 'zh-CN'];
    client.setQueryData(key, {
      pages: [
        {
          items: [summary('n1'), summary('n2', { title: '其他笔记' })],
          page: 1,
          page_size: 100,
          has_more: false,
        },
      ],
      pageParams: [1],
    });

    syncNoteCachesAfterSave(client, 'n2', snapshot());

    const pane = client.getQueryData<{ pages: NotePage[] }>(key);
    expect(pane?.pages[0].items.map((item) => item.note_id)).toEqual(['n1', 'n2']);
    expect(pane?.pages[0].items[1].updated_at).toBe(200);
  });

  it('reorders the shared middle-pane dirs list by updated_at', () => {
    const client = new QueryClient();
    const key = ['dirs', 'pane', 'shared', 's1', '工作', 'updated', 'desc'];
    const noteItem = (noteId: string, updatedAt: number): DirItem => ({
      path: `工作/${noteId}.md`,
      relative_path: `工作/${noteId}.md`,
      share_root_name: null,
      share_id: 's1',
      owner_name: 'owner',
      level: 'edit',
      name: `${noteId}.md`,
      title: noteId,
      type: 'note',
      note_id: noteId,
      updated_at: updatedAt,
      has_children: false,
    });
    client.setQueryData(key, { items: [noteItem('n1', 1), noteItem('n2', 2)] });

    syncNoteCachesAfterSave(client, 'n1', snapshot({ updated_at: 500 }));

    const data = client.getQueryData<{ items: DirItem[] }>(key);
    expect(data?.items.map((item) => item.note_id)).toEqual(['n1', 'n2']);
  });
});

describe('syncNoteCachesAfterDelete', () => {
  it('removes the deleted note from list caches and drops its detail cache immediately', () => {
    const { client, paneQueryKey } = setupClient();
    client.setQueryData(['note', 'n1'], { note_id: 'n1', title: '旧标题', content: '正文' });
    client.setQueryData(['note', 'n2'], { note_id: 'n2', title: '其他笔记', content: '正文' });

    syncNoteCachesAfterDelete(client, 'n1');

    const pane = client.getQueryData<{ pages: NotePage[] }>(paneQueryKey);
    expect(pane?.pages[0].items.map((item) => item.note_id)).toEqual(['n2']);
    const recent = client.getQueryData<NotePage>(['notes', 'home', 'recent']);
    expect(recent?.items.map((item) => item.note_id)).toEqual(['n2']);
    expect(client.getQueryData(['note', 'n1'])).toBeUndefined();
    expect(client.getQueryData(['note', 'n2'])).toBeDefined();
  });

  it('marks related caches stale without blocking on refetches', () => {
    const { client } = setupClient();
    syncNoteCachesAfterDelete(client, 'n1');

    const dirsQueries = client.getQueryCache().findAll({ queryKey: ['dirs'] });
    expect(dirsQueries.length).toBeGreaterThan(0);
    expect(dirsQueries.every((query) => query.state.isInvalidated)).toBe(true);
    const graphQueries = client.getQueryCache().findAll({ queryKey: ['graph'] });
    expect(graphQueries.length).toBe(1);
    expect(graphQueries.every((query) => query.state.isInvalidated)).toBe(true);
  });

  it('handles caches without pages or items gracefully', () => {
    const client = new QueryClient();
    client.setQueryData(['notes', 'other'], { ok: true });
    expect(() => syncNoteCachesAfterDelete(client, 'n1')).not.toThrow();
  });
});

describe('snippetFromContent', () => {
  it('strips common markdown markers and limits length', () => {
    expect(snippetFromContent('# 标题\n\n- [链接](https://example.com) **加粗**')).toBe(
      '标题 链接 加粗',
    );
    expect(snippetFromContent('a'.repeat(200))).toHaveLength(160);
  });
});
