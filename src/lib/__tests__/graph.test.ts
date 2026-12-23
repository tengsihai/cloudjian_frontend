import { describe, expect, it } from 'vitest';
import { noteEdges } from '../graph';
import type { GraphNote } from '../types';

function note(overrides: Partial<GraphNote> = {}): GraphNote {
  return {
    note_id: 'n1',
    title: '设计',
    slug: 'design',
    category_path: '工作',
    tags: [],
    created_at: 1,
    updated_at: 1,
    links: [],
    files: [],
    ...overrides,
  };
}

describe('noteEdges', () => {
  it('按标题 / 路径解析到最新笔记并去重、忽略自链', () => {
    const old = note({ note_id: 'old', title: '设计', slug: 'design', updated_at: 10 });
    const latest = note({ note_id: 'latest', title: '设计', slug: 'design', updated_at: 20 });
    const source = note({
      note_id: 'source',
      title: '来源',
      slug: 'source',
      updated_at: 5,
      links: ['设计', '设计', '工作/design', '来源', '不存在'],
    });
    const otherCategory = note({
      note_id: 'other',
      title: '设计',
      slug: 'design',
      category_path: '生活',
      updated_at: 99,
    });
    const edges = noteEdges([source, old, latest, otherCategory]);
    expect(edges).toEqual([{ source: 'source', target: 'latest', kind: 'link' }]);
  });
});
