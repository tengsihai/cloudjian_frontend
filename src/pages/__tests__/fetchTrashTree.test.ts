import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/errors';
import type { TrashItem, TrashPage } from '../../lib/types';
import { fetchTrashTree } from '../NotebookManagePage';

function note(path: string, deletedAt = 100): TrashItem {
  return {
    path,
    name: path.split('/').pop() ?? path,
    type: 'note',
    note_id: `id-${path}`,
    deleted_at: deletedAt,
    operator_name: 'alice',
    days_left: 14,
    has_children: false,
  };
}

function dir(path: string, hasChildren = true): TrashItem {
  return {
    path,
    name: path.split('/').pop() ?? path,
    type: 'dir',
    note_id: null,
    deleted_at: 100,
    operator_name: 'alice',
    days_left: 14,
    has_children: hasChildren,
  };
}

function page(items: TrashItem[], total = items.length): TrashPage {
  return { items, total };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('fetchTrashTree', () => {
  it('从回收站根拉取再按本笔记本过滤，不传 path 避免 404 TRASH_PATH_NOT_FOUND', async () => {
    const root = page(
      [
        dir('Claude'),
        note('Claude/a'),
        note('Other/b'),
        dir('Claude/Sub/Deep'),
        dir('Other/X/Y'),
      ],
      5,
    );
    const deep = page([note('Claude/Sub/Deep/D/E/deep')], 5);
    const getTrash = vi.spyOn(api, 'getTrash').mockImplementation(async (params) => {
      if (!params?.path) return root;
      if (params.path === 'Claude/Sub/Deep') return deep;
      throw new ApiError(404, '回收站路径不存在');
    });

    const result = await fetchTrashTree('Claude');

    expect(getTrash.mock.calls[0][0]).toEqual({ path: undefined, depth: 3 });
    expect(getTrash.mock.calls.map(([params]) => params?.path)).toEqual([undefined, 'Claude/Sub/Deep']);
    expect(result.items.map((item) => `${item.type}:${item.path}`)).toEqual([
      'note:Claude/a',
      'dir:Claude/Sub/Deep',
      'note:Claude/Sub/Deep/D/E/deep',
    ]);
    expect(result.total).toBe(5);
  });

  it('本笔记本没有回收站条目时返回空列表（不抛 404）', async () => {
    vi.spyOn(api, 'getTrash').mockResolvedValue(page([], 0));

    const result = await fetchTrashTree('Claude');

    expect(result).toEqual({ items: [], total: 0 });
  });

  it('展开子目录时遇到 404 跳过该子树，其余目录继续加载', async () => {
    const root = page([dir('A/B/C'), dir('A/B/D')], 2);
    const second = page([note('A/B/D/keep')], 2);
    vi.spyOn(api, 'getTrash').mockImplementation(async (params) => {
      if (!params?.path) return root;
      if (params.path === 'A/B/D') return second;
      throw new ApiError(404, '回收站路径不存在');
    });

    const result = await fetchTrashTree('A');

    expect(result.items.map((item) => item.path)).toEqual(['A/B/C', 'A/B/D', 'A/B/D/keep']);
  });

  it('非 404 错误继续抛出', async () => {
    vi.spyOn(api, 'getTrash').mockRejectedValue(new ApiError(500, '服务异常'));

    await expect(fetchTrashTree('Claude')).rejects.toThrow('服务异常');
  });
});
