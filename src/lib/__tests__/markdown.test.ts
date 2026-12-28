import { describe, expect, it } from 'vitest';
import {
  normalizeListIndent,
  renderMarkdown,
  sanitizeEmbedHtml,
  sanitizeInlineHtml,
  sanitizeInlineStyle,
  sanitizeSvg,
} from '../markdown';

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

describe('Embed and style hardening', () => {
  it('keeps only allowlisted https iframe hosts and overrides user allow permissions', () => {
    const html = sanitizeEmbedHtml(
      '<iframe src="https://www.youtube.com/embed/abc" allow="camera; microphone; geolocation" sandbox="allow-same-origin"></iframe>',
    );
    expect(html).toContain('src="https://www.youtube.com/embed/abc"');
    expect(html).toContain(
      'allow="autoplay; encrypted-media; picture-in-picture; fullscreen"',
    );
    expect(html).not.toContain('camera');
    expect(html).not.toContain('microphone');
    expect(html).not.toContain('geolocation');
    expect(html).toContain('sandbox="allow-scripts allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms allow-same-origin"');
    expect(html).toContain('allowfullscreen');
  });

  it('drops iframes with disallowed hosts, plain-http external URLs, and javascript URLs', () => {
    const disallowed = [
      '<iframe src="https://example.com/embed"></iframe>',
      '<iframe src="https://youtube.com.evil.example/embed"></iframe>',
      '<iframe src="http://www.youtube.com/embed/abc"></iframe>',
      '<iframe src="javascript:alert(1)"></iframe>',
      '<iframe src="//www.youtube.com/embed/abc"></iframe>',
    ];
    for (const source of disallowed) {
      expect(sanitizeEmbedHtml(source)).not.toContain('<iframe');
      expect(renderMarkdown(source)).not.toContain('<iframe');
    }
    expect(renderMarkdown('<iframe src="https://player.vimeo.com/video/1" allow="camera"></iframe>')).toContain(
      'allow="autoplay; encrypted-media; picture-in-picture; fullscreen"',
    );
  });

  it('keeps same-origin iframes sandboxed without allow-same-origin', () => {
    const sameOrigin = `${window.location.origin}/web/embed/demo`;
    const html = sanitizeEmbedHtml(`<iframe src="${sameOrigin}"></iframe>`);
    expect(html).toContain(`src="${sameOrigin}"`);
    expect(html).toContain(
      'sandbox="allow-scripts allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms"',
    );
    expect(html).not.toContain('allow-same-origin');
  });

  it('strips unsafe CSS declarations while preserving safe layout styles', () => {
    const html = renderMarkdown(
      '<div style="position:fixed;top:0;left:0;z-index:9999;background-image:url(https://evil.example/x);width:100px;color:red;vertical-align:middle;opacity:0;transform:scale(2)">x</div>',
    );
    expect(html).toContain('width: 100px');
    expect(html).toContain('color: red');
    expect(html).toContain('vertical-align: middle');
    expect(html).not.toContain('position');
    expect(html).not.toContain('z-index');
    expect(html).not.toContain('url(');
    expect(html).not.toContain('background-image');
    expect(html).not.toContain('opacity');
    expect(html).not.toContain('transform');
  });

  it('allows only bounded relative offsets', () => {
    expect(sanitizeInlineStyle('position:absolute;inset:0;color:red')).toBe('color: red');
    expect(sanitizeInlineStyle('position:relative;top:-0.25em;left:0')).toBe(
      'position: relative; top: -0.25em; left: 0',
    );
    expect(sanitizeInlineStyle('position:relative;top:9999em')).toBe('position: relative');
    expect(sanitizeInlineStyle('color: expression(alert(1)); width: 10px')).toBe('width: 10px');
    expect(sanitizeInlineStyle('color: red !important')).toBe('');
  });

  it('preserves KaTeX inline layout styles after sanitization', () => {
    const html = renderMarkdown('$\\frac{1}{2}$');
    expect(html).toContain('class="katex"');
    expect(html).toContain('height:');
    expect(html).toContain('vertical-align:');
    expect(html).toContain('style="');
  });

  it('strips dangerous link/media/SVG URLs and unsafe data URIs', () => {
    const link = renderMarkdown('[x](javascript:alert(1))');
    expect(link).not.toContain('javascript:');
    expect(link).not.toContain('href');

    const video = sanitizeEmbedHtml(
      '<video src="javascript:alert(1)" poster="javascript:alert(2)"></video>',
    );
    expect(video).not.toContain('javascript:');
    expect(video).not.toContain('src=');
    expect(video).not.toContain('poster=');

    const safeImage = renderMarkdown('![x](data:image/png;base64,iVBORw0KGgo=)');
    expect(safeImage).toContain('data:image/png;base64,iVBORw0KGgo=');
    const unsafeImage = renderMarkdown(
      '![x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    );
    expect(unsafeImage).not.toContain('data:text/html');
    expect(unsafeImage).not.toContain('src=');
    const svgImage = renderMarkdown(
      '![x](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+)',
    );
    expect(svgImage).not.toContain('data:image/svg+xml');

    const dataLink = sanitizeInlineHtml(
      '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>',
    );
    expect(dataLink).not.toContain('data:text/html');

    const svg = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><use href="https://evil.example/x"/><rect width="10" height="10" fill="url(https://evil.example/x)"/></svg>',
    );
    expect(svg).not.toContain('evil.example');
    expect(svg).not.toContain('url(');
  });
});

describe('Colored highlight and sup/sub', () => {
  it('renders default and colored highlights', () => {
    expect(renderMarkdown('==文字==')).toContain('<mark>文字</mark>');
    expect(renderMarkdown('=={yellow}文字==')).toContain('<mark>文字</mark>');
    expect(renderMarkdown('=={green}文字==')).toContain('<mark data-mark-color="green">文字</mark>');
    expect(renderMarkdown('=={blue}**粗**==')).toContain(
      '<mark data-mark-color="blue"><strong>粗</strong></mark>',
    );
    expect(renderMarkdown('=={purple}文字==')).toContain(
      '<mark data-mark-color="purple">文字</mark>',
    );
    expect(renderMarkdown('=={red}文字==')).toContain('<mark data-mark-color="red">文字</mark>');
    for (const color of ['orange', 'pink', 'cyan', 'teal', 'lime', 'indigo', 'brown', 'gray']) {
      expect(renderMarkdown(`=={${color}}文字==`)).toContain(
        `<mark data-mark-color="${color}">文字</mark>`,
      );
    }
  });

  it('keeps unknown colors as default yellow highlight text', () => {
    expect(renderMarkdown('=={silver}文字==')).toContain('<mark>{silver}文字</mark>');
  });

  it('renders superscript and subscript inline HTML', () => {
    expect(renderMarkdown('H<sub>2</sub>O')).toContain('H<sub>2</sub>O');
    expect(renderMarkdown('x<sup>2</sup>')).toContain('x<sup>2</sup>');
    expect(sanitizeInlineHtml('<sup>2</sup><sub>3</sub>')).toBe('<sup>2</sup><sub>3</sub>');
  });
});

describe('Nested list rendering', () => {
  it('normalizes sub-item indentation to the parent content column', () => {
    expect(normalizeListIndent('1. a\n  1. b\n2. c\n')).toBe('1. a\n   1. b\n2. c\n');
    expect(normalizeListIndent('10. a\n   1. b\n')).toBe('10. a\n    1. b\n');
    expect(normalizeListIndent('1. a\n   1. b\n')).toBe('1. a\n   1. b\n');
    expect(normalizeListIndent('```\n1. a\n  1. b\n```\n')).toBe('```\n1. a\n  1. b\n```\n');
  });

  it('renders ordered sub-items indented by two spaces as a nested list', () => {
    const html = renderMarkdown(
      '1. Node.js\n  1. Express\n  2. Koa\n  3. Sails\n2. Go\n3. Java\n',
    );
    expect(html).toMatch(
      /<ol>\s*<li>Node\.js<ol>\s*<li>Express<\/li>\s*<li>Koa<\/li>\s*<li>Sails<\/li>\s*<\/ol>\s*<\/li>\s*<li>Go<\/li>\s*<li>Java<\/li>\s*<\/ol>/,
    );
  });

  it('supports deeper nesting and mixed ordered / unordered lists', () => {
    const deep = renderMarkdown('1. a\n  1. b\n    1. c\n');
    expect(deep).toContain('<li>a<ol>');
    expect(deep).toContain('<li>b<ol>');
    expect(deep).toContain('<li>c</li>');

    const mixed = renderMarkdown('1. A\n  - B\n    - C\n2. D\n');
    expect(mixed).toContain('<li>A<ul>');
    expect(mixed).toContain('<li>B<ul>');
    expect(mixed).toContain('<li>D</li>');
  });

  it('keeps same-indent items as siblings and leaves fenced code untouched', () => {
    const siblings = renderMarkdown('1. a\n2. b\n');
    expect(siblings).not.toContain('<li>a<ol>');
    expect(siblings.match(/<li>/g)).toHaveLength(2);

    const fence = renderMarkdown('```\n1. a\n  1. b\n```\n');
    expect(fence).toContain('1. a\n  1. b');
    expect(fence).not.toContain('<ol>');
  });
});

describe('Task list rendering', () => {
  it('renders disabled task checkboxes by default', () => {
    const html = renderMarkdown('- [ ] a\n- [x] b');
    expect(html).toContain('class="md-task-checkbox"');
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(html.match(/checked=""/g)).toHaveLength(1);
  });

  it('renders clickable task checkboxes when interactive tasks are enabled', () => {
    const html = renderMarkdown('- [ ] a\n- [x] b', { interactiveTasks: true });
    expect(html).toContain('class="md-task-checkbox"');
    expect(html).not.toContain('disabled');
    expect(html.match(/checked=""/g)).toHaveLength(1);
  });
});
