import { describe, expect, it } from 'vitest';
import { formatMarkdown, formatMarkdownWithMeta } from '../markdownFormat';

describe('markdownFormat', () => {
  it('normalizes headings, list markers and blank lines', () => {
    const input = '# 标题   \n\n\n* 一\n+ 二\n\n1) 三\n';
    expect(formatMarkdown(input)).toBe('# 标题\n\n- 一\n- 二\n\n1. 三\n');
  });

  it('normalizes CRLF and trims table trailing spaces', () => {
    const input = '| a | b |  \r\n| --- | --- |\r\n| 1 | 2 |   \r\n';
    expect(formatMarkdown(input)).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |\n');
  });

  it('preserves fenced code block bodies and math blocks', () => {
    expect(formatMarkdown('```js\nconst x = 1  \n```\n')).toBe('```js\nconst x = 1  \n```\n');
    expect(formatMarkdown('$$\nx = 1\n$$\n')).toBe('$$\nx = 1\n$$\n');
  });

  it('reports source line origins and marks inserted blanks as null', () => {
    const result = formatMarkdownWithMeta('段落\n# 标题\n内容');
    expect(result.text).toBe('段落\n\n# 标题\n\n内容\n');
    expect(result.lineOrigins).toEqual([0, null, 1, null, 2]);
  });

  it('returns empty output for empty input', () => {
    expect(formatMarkdown('')).toBe('');
    expect(formatMarkdownWithMeta('').lineOrigins).toEqual([]);
  });
});
