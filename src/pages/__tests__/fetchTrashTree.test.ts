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
  it('只从回收站根拉取一次并按本笔记本过滤，不递归深层历史目录', async () => {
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
    const getTrash = vi.spyOn(api, 'getTrash').mockResolvedValue(root);

    const result = await fetchTrashTree('Claude');

    expect(getTrash).toHaveBeenCalledTimes(1);
    expect(getTrash.mock.calls[0][0]).toEqual({ depth: 3 });
    expect(result.items.map((item) => `${item.type}:${item.path}`)).toEqual([
      'note:Claude/a',
      'dir:Claude/Sub/Deep',
    ]);
    expect(result.total).toBe(5);
  });

  it('本笔记本没有回收站条目时返回空列表（不抛 404）', async () => {
    vi.spyOn(api, 'getTrash').mockResolvedValue(page([], 0));

    const result = await fetchTrashTree('Claude');

    expect(result).toEqual({ items: [], total: 0 });
  });

  it('请求失败继续抛出', async () => {
    vi.spyOn(api, 'getTrash').mockRejectedValue(new ApiError(500, '服务异常'));

    await expect(fetchTrashTree('Claude')).rejects.toThrow('服务异常');
  });
});
