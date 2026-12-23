import { describe, expect, it } from 'vitest';
import {
  buildIframeEmbed,
  IFRAME_ALLOW_POLICY,
  isAllowedIframeUrl,
  normalizeIframeUrl,
} from '../embeds';

describe('iframe URL allowlist', () => {
  it('accepts allowlisted https embed hosts and same-origin URLs', () => {
    expect(isAllowedIframeUrl('https://www.youtube.com/embed/abc')).toBe(true);
    expect(isAllowedIframeUrl('https://player.vimeo.com/video/1')).toBe(true);
    expect(isAllowedIframeUrl('https://docs.google.com/presentation/d/1/embed')).toBe(true);
    expect(isAllowedIframeUrl(`${window.location.origin}/web/embed/demo`)).toBe(true);
  });

  it('rejects arbitrary hosts, http external URLs, lookalike domains, and credentials', () => {
    expect(isAllowedIframeUrl('https://example.com/embed')).toBe(false);
    expect(isAllowedIframeUrl('https://youtube.com.evil.example/embed')).toBe(false);
    expect(isAllowedIframeUrl('http://www.youtube.com/embed/abc')).toBe(false);
    expect(isAllowedIframeUrl('https://user:password@www.youtube.com/embed/abc')).toBe(false);
    expect(isAllowedIframeUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedIframeUrl('//www.youtube.com/embed/abc')).toBe(false);
  });

  it('normalizes allowed URLs and embeds a fixed allow policy', () => {
    expect(normalizeIframeUrl(' https://www.youtube.com/embed/abc ')).toBe(
      'https://www.youtube.com/embed/abc',
    );
    expect(normalizeIframeUrl('https://example.com/embed')).toBeNull();
    const embed = buildIframeEmbed('https://www.youtube.com/embed/abc');
    expect(embed).toContain(`allow="${IFRAME_ALLOW_POLICY}"`);
    expect(IFRAME_ALLOW_POLICY).not.toContain('camera');
    expect(IFRAME_ALLOW_POLICY).not.toContain('microphone');
  });
});
