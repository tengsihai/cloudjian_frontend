import { describe, expect, it } from 'vitest';
import { patchPreviewHtml } from '../previewPatch';

describe('patchPreviewHtml', () => {
  it('reuses unchanged nodes and updates changed nodes in place', () => {
    const container = document.createElement('div');
    patchPreviewHtml(container, '<p>hello</p><p>world</p>');
    const firstParagraph = container.querySelector('p');
    expect(firstParagraph?.textContent).toBe('hello');

    patchPreviewHtml(container, '<p>hello</p><p>world</p>');
    expect(container.querySelector('p')).toBe(firstParagraph);

    patchPreviewHtml(container, '<p>hello</p><p>changed</p>');
    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs[0]).toBe(firstParagraph);
    expect(paragraphs[1]?.textContent).toBe('changed');
  });

  it('preserves a hydrated asset image src when the new template still has the placeholder', () => {
    const html =
      '<p><img data-asset-id="A1" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" alt="x"></p>';
    const container = document.createElement('div');
    patchPreviewHtml(container, html);
    const image = container.querySelector('img');
    expect(image).not.toBeNull();
    image?.setAttribute('src', 'https://cdn.example/real.png');

    patchPreviewHtml(container, html);
    expect(container.querySelector('img')).toBe(image);
    expect(image?.getAttribute('src')).toBe('https://cdn.example/real.png');
  });
});
