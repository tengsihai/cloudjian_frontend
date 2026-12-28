import { describe, expect, it } from 'vitest';
import { renderMarkdown, sanitizeInlineHtml, sanitizeSvg } from '../markdown';

describe('Markdown sanitization security suite', () => {
  it('removes script tags and event handler attributes', () => {
    const html = renderMarkdown(
      '<script>alert(1)</script><img src="https://cdn.example/a.png" onerror="alert(2)"><div onclick="alert(3)">ok</div>',
    );
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('onclick');
    expect(html).toContain('ok');
  });

  it('rejects javascript and malicious data URIs in links and inline HTML', () => {
    const link = renderMarkdown('[x](javascript:alert(1))');
    expect(link).not.toContain('javascript:');
    expect(link).not.toContain('href');

    const dataLink = renderMarkdown(
      '[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    );
    expect(dataLink).not.toContain('data:text/html');

    const inlineLink = sanitizeInlineHtml(
      '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>',
    );
    expect(inlineLink).not.toContain('data:text/html');
  });

  it('forces the iframe sandbox and never grants allow-same-origin to same-origin embeds', () => {
    const external = renderMarkdown(
      '<iframe src="https://www.youtube.com/embed/x" sandbox="allow-same-origin"></iframe>',
    );
    expect(external).toContain(
      'sandbox="allow-scripts allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms allow-same-origin"',
    );
    expect(external).toContain('loading="lazy"');
    expect(external).toContain('referrerpolicy="strict-origin-when-cross-origin"');

    const sameOrigin = `${window.location.origin}/web/embed/demo`;
    const same = renderMarkdown(`<iframe src="${sameOrigin}"></iframe>`);
    expect(same).toContain(
      'sandbox="allow-scripts allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms"',
    );
    expect(same).not.toContain('allow-same-origin');
  });

  it('strips external SVG href and url() references', () => {
    const svg = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><use href="https://evil.example/x"/><rect fill="url(https://evil.example/y)" width="10" height="10"/></svg>',
    );
    expect(svg).not.toContain('evil.example');
    expect(svg).not.toContain('url(');
  });

  it('keeps only allowlisted mark colors and drops unknown values', () => {
    const html = renderMarkdown(
      '<mark data-mark-color="green">g</mark><mark data-mark-color="silver">p</mark><mark data-mark-color="RED" onclick="alert(1)">r</mark><mark data-mark-color="yellow">y</mark>',
    );
    expect(html).toContain('<mark data-mark-color="green">g</mark>');
    expect(html).toContain('<mark>p</mark>');
    expect(html).toContain('<mark data-mark-color="red">r</mark>');
    expect(html).toContain('<mark>y</mark>');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('silver');
  });
});
