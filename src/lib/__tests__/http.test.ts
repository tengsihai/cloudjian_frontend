import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout, request, RequestTimeoutError } from '../http';
import { setActiveLang } from '../i18n';
import { realApi } from '../realApi';

beforeEach(() => {
  setActiveLang('zh-CN');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('http request timeouts', () => {
  it('unwraps the success envelope and returns ETag', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ statuscode: 200, body: { ok: true } }), {
        status: 200,
        headers: { etag: '"v1"' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await request<{ ok: boolean }>('GET', '/notes', { anonymous: true });
    expect(res.data).toEqual({ ok: true });
    expect(res.etag).toBe('"v1"');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/notes'),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('aborts a hung request after the default 30s timeout', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const promise = request('GET', '/slow', { anonymous: true });
    const assertion = expect(promise).rejects.toBeInstanceOf(RequestTimeoutError);
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the timeout active while reading the response body', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const response = {
        status: 200,
        ok: true,
        headers: new Headers(),
        text: () =>
          new Promise<string>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          }),
      };
      return response as unknown as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const promise = request('GET', '/slow-body', { anonymous: true });
    const assertion = expect(promise).rejects.toBeInstanceOf(RequestTimeoutError);
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
  });

  it('uses the upload timeout message for direct uploads', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          }),
      ),
    );

    const promise = fetchWithTimeout(
      'https://upload.example/put',
      { method: 'PUT' },
      1_000,
      '上传超时，请稍后重试',
    );
    const assertion = expect(promise).rejects.toThrow('上传超时，请稍后重试');
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;
  });

  it('does not convert non-timeout network failures into timeout errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(fetchWithTimeout('https://example.test', {}, 1_000)).rejects.toThrow(
      'Failed to fetch',
    );
  });

  it('aborts an in-flight request when the external signal aborts', async () => {
    let fetchSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      fetchSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const promise = request('GET', '/slow', { anonymous: true, signal: controller.signal });
    expect(fetchSignal).toBeDefined();
    expect(fetchSignal).not.toBe(controller.signal);
    expect(fetchSignal?.aborted).toBe(false);

    controller.abort();
    const error = await promise.then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toMatchObject({ name: 'AbortError' });
    expect(error).not.toBeInstanceOf(RequestTimeoutError);
    expect(fetchSignal?.aborted).toBe(true);
  });

  it('rejects immediately for an already-aborted external signal without calling fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort();

    await expect(
      request('GET', '/skip', { anonymous: true, signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still times out when an external signal is present but not aborted', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const promise = request('GET', '/slow', {
      anonymous: true,
      signal: controller.signal,
    });
    const assertion = expect(promise).rejects.toBeInstanceOf(RequestTimeoutError);
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
  });

  it('honors init.signal in fetchWithTimeout without reporting a timeout', async () => {
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const promise = fetchWithTimeout('https://upload.example/put', {
      method: 'PUT',
      signal: controller.signal,
    });
    controller.abort();
    const error = await promise.then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toMatchObject({ name: 'AbortError' });
    expect(error).not.toBeInstanceOf(RequestTimeoutError);
  });

  it('forwards external signals through realApi to fetch', async () => {
    let fetchSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      fetchSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const promise = realApi.getPublicNote('token-1', { signal: controller.signal });
    expect(fetchSignal).toBeDefined();
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchSignal?.aborted).toBe(true);
  });

  it('forwards search page and page_size and preserves has_more', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          statuscode: 200,
          body: { items: [], has_more: true, total_hint: 45 },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await realApi.search('设计', 2);
    expect(result).toEqual({ items: [], has_more: true, total_hint: 45 });

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.get('q')).toBe('设计');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('page_size')).toBe('20');
  });
});
