import { describe, expect, it } from 'vitest';
import {
  backlinks,
  buildWikiLinkIndex,
  cleanTarget,
  outgoingLinks,
  parseWikiLink,
  parseWikiLinks,
  resolveWikiLink,
} from '../wikiLinks';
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

describe('wikiLinks', () => {
  it('parses and deduplicates targets case-insensitively', () => {
    expect(parseWikiLinks('[[Alpha]] [[alpha|A]] [[Beta#小节|B]] [[  |x]]')).toEqual([
      'Alpha',
      'Beta',
    ]);
    const many = Array.from({ length: 205 }, (_, index) => `[[t${index}]]`).join(' ');
    expect(parseWikiLinks(many)).toHaveLength(200);
  });

  it('normalizes targets to NFC and deduplicates with Python casefold semantics', () => {
    expect(parseWikiLinks('[[e\u0301]] [[é]]')).toEqual(['é']);
    expect(parseWikiLinks('[[ß]] [[ss]] [[ẞ]]')).toEqual(['ß']);
    expect(parseWikiLinks('[[ς]] [[σ]] [[Σ]]')).toEqual(['ς']);
    expect(parseWikiLinks('[[I]] [[ı]] [[i]]')).toEqual(['I', 'ı']);
    expect(parseWikiLinks('[[İ]] [[i\u0307]]')).toEqual(['İ']);
    expect(parseWikiLinks('[[ﬁ]] [[fi]]')).toEqual(['ﬁ']);
    expect(parseWikiLinks('[[ꭰ]] [[Ꭰ]]')).toEqual(['ꭰ']);
    expect(resolveWikiLink('ß', [note({ title: 'SS', slug: 'ss' })], '工作')?.title).toBe('SS');
  });

  it('parses display labels and cleans anchors', () => {
    expect(cleanTarget(' 目标 # 标题 ')).toBe('目标');
    expect(parseWikiLink('目标#节|显示')).toEqual({ target: '目标', label: '显示' });
    expect(parseWikiLink('目标')).toEqual({ target: '目标', label: '目标' });
    expect(parseWikiLink(' | 只有显示')).toBeNull();
  });

  it('resolves links only within the same notebook and prefers the latest note', () => {
    const old = note({ note_id: 'old', updated_at: 10 });
    const latest = note({ note_id: 'latest', updated_at: 20 });
    const otherNotebook = note({ note_id: 'other', category_path: '生活', updated_at: 99 });
    const notes = [old, latest, otherNotebook];

    expect(resolveWikiLink('设计', notes, '工作')?.note_id).toBe('latest');
    expect(resolveWikiLink('设计', notes, '生活')?.note_id).toBe('other');
    expect(resolveWikiLink('工作/design', notes, '工作')?.note_id).toBe('latest');
    expect(resolveWikiLink('不存在', notes, '工作')).toBeNull();
  });

  it('computes outgoing links and backlinks', () => {
    const target = note({ note_id: 'b', title: 'B', slug: 'b', links: [] });
    const source = note({ note_id: 'a', title: 'A', slug: 'a', links: ['B|目标 B'] });
    const otherCategory = note({
      note_id: 'c',
      title: 'C',
      slug: 'c',
      category_path: '生活',
      links: ['B'],
    });
    const notes = [source, target, otherCategory];

    expect(outgoingLinks(source, notes)).toEqual([
      { target: 'B', label: '目标 B', note: target },
    ]);
    expect(backlinks(target, notes).map((item) => item.note_id)).toEqual(['a']);
  });

  it('索引与单条解析口径一致：同标题取最新，更新时间相同保留靠前项', () => {
    const first = note({ note_id: 'first', updated_at: 10 });
    const second = note({ note_id: 'second', updated_at: 10 });
    const older = note({ note_id: 'older', updated_at: 5 });
    const notes = [first, second, older];
    const index = buildWikiLinkIndex(notes);
    expect(index.resolve('设计', '工作')?.note_id).toBe('first');
    expect(index.resolve('工作/design', '工作')?.note_id).toBe('first');
    expect(index.resolve('设计', '不存在')).toBeNull();
    expect(index.resolve('工作/design', '工作')?.note_id).toBe(
      resolveWikiLink('工作/design', notes, '工作')?.note_id,
    );
  });

  it('按标题路径与 slug 路径解析，并正确统计入链', () => {
    const target = note({ note_id: 't', title: '年度总结', slug: 'annual', links: [] });
    const byTitlePath = note({
      note_id: 'a',
      title: 'A',
      slug: 'a',
      links: ['工作/年度总结'],
    });
    const bySlugPath = note({ note_id: 'b', title: 'B', slug: 'b', links: ['工作/annual'] });
    const notes = [target, byTitlePath, bySlugPath];
    const index = buildWikiLinkIndex(notes);
    expect(index.resolve('工作/年度总结', '工作')?.note_id).toBe('t');
    expect(index.resolve('工作/annual', '工作')?.note_id).toBe('t');
    expect(backlinks(target, notes).map((item) => item.note_id)).toEqual(['a', 'b']);
  });
});
