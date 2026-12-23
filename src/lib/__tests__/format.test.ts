import { describe, expect, it, vi } from 'vitest';
import {
  downloadBlob,
  formatBytes,
  formatDateTime,
  formatDocSize,
  formatTime,
  markdownSize,
  percent,
  setActiveTimeZone,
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

  it('formats timestamps in the configured time zone and ignores invalid zones', () => {
    const ts = Date.UTC(2024, 0, 1, 0, 0);
    try {
      setActiveTimeZone('UTC');
      const utc = formatDateTime(ts, 'en');
      setActiveTimeZone('Asia/Tokyo');
      const tokyo = formatDateTime(ts, 'en');
      expect(utc).not.toBe(tokyo);
      expect(tokyo).toMatch(/09:00/);
      expect(formatDateTime(ts, 'en', 'America/New_York')).toMatch(/07:00 PM/);
      setActiveTimeZone('Not/AZone');
      expect(() => formatDateTime(ts, 'en')).not.toThrow();
    } finally {
      setActiveTimeZone('Asia/Shanghai');
    }
  });

  it('revokes blob download URLs asynchronously', () => {
    vi.useFakeTimers();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    const create = vi.fn(() => 'blob:mock');
    const revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    try {
      downloadBlob(new Blob(['hello']), 'note.md');
      expect(create).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
      expect(revoke).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(revoke).toHaveBeenCalledWith('blob:mock');
    } finally {
      click.mockRestore();
      if (originalCreate) {
        Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: originalCreate });
      } else {
        delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
      }
      if (originalRevoke) {
        Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: originalRevoke });
      } else {
        delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
      }
      vi.useRealTimers();
    }
  });
});
