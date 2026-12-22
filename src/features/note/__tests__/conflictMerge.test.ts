import { describe, expect, it } from 'vitest';
import { applyDecision, computeLineDiff } from '../ConflictPanel';

describe('conflict line diff and merge', () => {
  it('finds changed lines with surrounding context', () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nB\nc');
    expect(diff.hunks).toHaveLength(1);
    expect(diff.hunks[0]).toMatchObject({
      mineStart: 1,
      mineEnd: 2,
      serverStart: 1,
      serverEnd: 2,
      mineLines: ['b'],
      serverLines: ['B'],
    });
    expect([...diff.mineChanged]).toEqual([1]);
    expect([...diff.serverChanged]).toEqual([1]);
  });

  it('applies accept / reject decisions to the merged text', () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nB\nc');
    const hunks = diff.hunks;
    expect(applyDecision('a\nb\nc', hunks, ['pending'], 0, 'accept')).toBe('a\nB\nc');
    expect(applyDecision('a\nB\nc', hunks, ['accept'], 0, 'reject')).toBe('a\nb\nc');
    expect(applyDecision('a\nb\nc', hunks, ['pending'], 0, 'pending')).toBe('a\nb\nc');
  });

  it('handles insertions and deletions as zero-length ranges', () => {
    const insertion = computeLineDiff('a\nc', 'a\nb\nc');
    expect(insertion.hunks[0]).toMatchObject({
      mineStart: 1,
      mineEnd: 1,
      mineLines: [],
      serverLines: ['b'],
    });
    expect(applyDecision('a\nc', insertion.hunks, ['pending'], 0, 'accept')).toBe('a\nb\nc');

    const deletion = computeLineDiff('a\nb\nc', 'a\nc');
    expect(deletion.hunks[0]).toMatchObject({
      mineLines: ['b'],
      serverLines: [],
    });
    expect(applyDecision('a\nb\nc', deletion.hunks, ['pending'], 0, 'accept')).toBe('a\nc');
  });

  it('falls back to one whole hunk for very large diffs', () => {
    const mine = Array.from({ length: 1100 }, (_, index) => `m-${index}`).join('\n');
    const server = Array.from({ length: 1100 }, (_, index) => `s-${index}`).join('\n');
    const diff = computeLineDiff(mine, server);
    expect(diff.hunks).toHaveLength(1);
    expect(diff.hunks[0].mineLines).toHaveLength(1100);
    expect(diff.hunks[0].serverLines).toHaveLength(1100);
  });
});
