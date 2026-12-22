import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { snippetFromContent, syncNoteCachesAfterSave, type SavedNoteSnapshot } from '../noteCache';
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

  it('handles missing graph cache gracefully', () => {
    const client = new QueryClient();
    expect(syncNoteCachesAfterSave(client, 'n1', snapshot()).graphLinksChanged).toBe(false);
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
