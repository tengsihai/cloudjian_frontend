import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatDateTime,
  formatDocSize,
  formatTime,
  markdownSize,
  percent,
  titleFromMarkdown,
} from '../format';

describe('format helpers', () => {
  it('formats bytes and doc sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(markdownSize('hello')).toBe(5);
    expect(formatDocSize('a'.repeat(1024))).toBe('1.0 KB');
    expect(formatDocSize('abc')).toBe('3 B');
  });

  it('calculates percentages and guards zero totals', () => {
    expect(percent(1, 4)).toBe(25);
    expect(percent(0, 0)).toBe(0);
    expect(percent(5, 4)).toBe(100);
  });

  it('extracts a clean title from Markdown', () => {
    expect(titleFromMarkdown('\n# 标题 **加粗**\n正文', '无标题')).toBe('标题 加粗');
    expect(titleFromMarkdown('\n---\n[链接](https://example.com) 说明', '无标题')).toBe('链接 说明');
    expect(titleFromMarkdown('\n\n', '无标题')).toBe('无标题');
  });

  it('returns a dash for missing timestamps', () => {
    expect(formatTime(null)).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
  });
});
