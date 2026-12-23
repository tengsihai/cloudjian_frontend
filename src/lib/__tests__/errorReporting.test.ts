import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorReporter, sendErrorReport } from '../errorReporting';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ErrorReporter', () => {
  it('sends a sanitized payload to the configured endpoint', () => {
    const transport = vi.fn();
    const reporter = new ErrorReporter({
      endpoint: 'https://collector.example/errors',
      transport,
      now: () => 1_700_000_000_000,
    });
    const error = new Error('boom');
    error.stack = 'Error: boom\n    at https://app.example/web/assets/index.js?v=9:1:2';

    reporter.report(error, 'error', {
      source: 'https://app.example/web/assets/index.js?v=9',
      lineno: 42,
      colno: 7,
    });

    expect(transport).toHaveBeenCalledTimes(1);
    const [endpoint, body, payload] = transport.mock.calls[0];
    expect(endpoint).toBe('https://collector.example/errors');
    expect(JSON.parse(body)).toMatchObject({
      kind: 'error',
      message: 'boom',
      source: 'https://app.example/web/assets/index.js',
      lineno: 42,
      colno: 7,
      page: window.location.pathname,
      timestamp: '2023-11-14T22:13:20.000Z',
    });
    expect(payload.stack).toContain('https://app.example/web/assets/index.js');
    expect(payload.stack).not.toContain('?v=9');
    expect(payload.event_id).toBeTruthy();
  });

  it('dedupes repeated errors and caps reports per page session', () => {
    let now = 1_000;
    const transport = vi.fn();
    const reporter = new ErrorReporter({
      endpoint: '/collect',
      transport,
      now: () => now,
      dedupeWindowMs: 1_000,
      maxReports: 2,
    });

    reporter.report(new Error('same'), 'error');
    reporter.report(new Error('same'), 'error');
    expect(transport).toHaveBeenCalledTimes(1);

    now = 2_001;
    reporter.report(new Error('same'), 'error');
    reporter.report(new Error('other'), 'error');
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it('ignores benign browser noise and invalid endpoints', () => {
    const transport = vi.fn();
    const reporter = new ErrorReporter({ endpoint: '/collect', transport });
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    reporter.report(abort, 'unhandledrejection');
    reporter.report(new Error('ResizeObserver loop limit exceeded'), 'error');

    const invalid = new ErrorReporter({ endpoint: 'javascript:alert(1)', transport });
    invalid.report(new Error('never sent'));
    expect(transport).not.toHaveBeenCalled();
  });

  it('redacts bearer tokens and query strings in stacks', () => {
    const transport = vi.fn();
    const reporter = new ErrorReporter({ endpoint: '/collect', transport });
    const error = new Error('boom');
    error.stack =
      'Error: boom\n    at https://app.example/web/assets/index.js?token=secret\n    Authorization: Bearer abc.def.ghi';
    reporter.report(error, 'error');
    const payload = transport.mock.calls[0][2];
    expect(payload.stack).not.toContain('token=secret');
    expect(payload.stack).toContain('Bearer [redacted]');
  });

  it('installs window error and unhandledrejection listeners and cleans them up', () => {
    const transport = vi.fn();
    const reporter = new ErrorReporter({
      endpoint: 'https://collector.example/errors',
      transport,
      now: () => 1_700_000_000_000,
    });
    const cleanup = reporter.install(window);

    window.dispatchEvent(
      new ErrorEvent('error', {
        message: 'boom',
        error: new Error('boom'),
        filename: 'https://app.example/web/assets/index.js?v=1',
        lineno: 10,
        colno: 3,
      }),
    );
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][2]).toMatchObject({
      kind: 'error',
      message: 'boom',
      source: 'https://app.example/web/assets/index.js',
      lineno: 10,
      colno: 3,
    });

    const rejection = new Event('unhandledrejection') as Event & { reason?: unknown };
    rejection.reason = new Error('rejected');
    window.dispatchEvent(rejection);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[1][2]).toMatchObject({
      kind: 'unhandledrejection',
      message: 'rejected',
    });

    cleanup();
    window.dispatchEvent(new Event('error'));
    expect(transport).toHaveBeenCalledTimes(2);
  });
});

describe('sendErrorReport', () => {
  it('uses sendBeacon with a text/plain blob', () => {
    const beacon = vi.fn().mockReturnValue(true);
    const original = navigator.sendBeacon;
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    try {
      sendErrorReport('/collect', '{"ok":true}');
      expect(beacon).toHaveBeenCalledTimes(1);
      const [url, blob] = beacon.mock.calls[0];
      expect(url).toBe('/collect');
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type.toLowerCase()).toBe('text/plain;charset=utf-8');
    } finally {
      Object.defineProperty(navigator, 'sendBeacon', { value: original, configurable: true });
    }
  });

  it('falls back to keepalive fetch when sendBeacon declines', () => {
    const original = navigator.sendBeacon;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 200 }));
    Object.defineProperty(navigator, 'sendBeacon', {
      value: vi.fn().mockReturnValue(false),
      configurable: true,
    });
    try {
      sendErrorReport('https://collector.example/errors', '{"ok":true}');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe('https://collector.example/errors');
      expect(fetchMock.mock.calls[0][1]).toMatchObject({
        method: 'POST',
        keepalive: true,
        mode: 'cors',
      });
    } finally {
      Object.defineProperty(navigator, 'sendBeacon', { value: original, configurable: true });
    }
  });
});
