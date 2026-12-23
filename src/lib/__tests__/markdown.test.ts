import { describe, expect, it } from 'vitest';
import { renderMarkdown, sanitizeInlineHtml } from '../markdown';

describe('Markdown link sanitization', () => {
  it('adds noopener to target=_blank links and preserves existing rel tokens', () => {
    const html = renderMarkdown(
      '<a href="https://external.example" target="_blank" rel="nofollow">external</a>',
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="nofollow noopener"');
  });

  it('does not duplicate noopener and leaves non-blank links alone', () => {
    const duplicate = sanitizeInlineHtml(
      '<a href="https://external.example" target="_blank" rel="noopener">x</a>',
    );
    expect(duplicate).toContain('rel="noopener"');
    expect(duplicate).not.toContain('noopener noopener');

    const sameTab = sanitizeInlineHtml('<a href="https://external.example" target="_self">x</a>');
    expect(sameTab).toContain('target="_self"');
    expect(sameTab).not.toContain('noopener');
  });
});

describe('Markdown syntax without lookbehind regexes', () => {
  it('renders inline math while ignoring spaced or currency-like dollars', () => {
    expect(renderMarkdown('$a + b$')).toContain('class="katex"');
    expect(renderMarkdown('$ a$')).not.toContain('class="katex"');
    expect(renderMarkdown('$a $')).not.toContain('class="katex"');
  });

  it('highlights markdown code blocks without letting snake_case open emphasis', () => {
    const html = renderMarkdown('```markdown\nsnake_case\n**bold**\n_italic_\n```');
    expect(html).toContain('snake_case');
    expect(html).not.toContain('<span class="hljs-emphasis">snake');
    expect(html).toContain('<span class="hljs-strong">**bold**</span>');
    expect(html).toContain('<span class="hljs-emphasis">_italic_</span>');
  });
});
