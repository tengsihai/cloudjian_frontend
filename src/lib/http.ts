import { API_BASE } from './config';
import { getAccessTokenAsync, onAccountDisabled, onPasswordChangeRequired, onUnauthorized, recoverSession } from './auth';
import { AUTH_SESSION_STALE_MESSAGE, ApiError, isAccountDisabledError } from './errors';
import { localize, localizeVars } from './i18n';

type Query = Record<string, string | number | boolean | undefined | null>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
  /** 匿名接口（公开笔记）不附带 Authorization */
  anonymous?: boolean;
  /** 单次请求超时（毫秒）；默认 30 秒。 */
  timeoutMs?: number;
  /** 外部取消信号（React Query 的 context.signal / 上传取消）；与超时合并。 */
  signal?: AbortSignal;
}

export interface ApiResponse<T> {
  data: T;
  etag: string | null;
  status: number;
}

export const REQUEST_TIMEOUT_MS = 30_000;
/** 浏览器直传 S3 的上传超时：大文件慢网需要比普通接口更长时间。 */
export const UPLOAD_TIMEOUT_MS = 10 * 60_000;

/** 请求超时。故意不继承 ApiError：没有 HTTP 状态码，React Query 会按网络错误重试一次。 */
export class RequestTimeoutError extends Error {
  readonly timeout = true;

  constructor(message = localize('请求超时，请稍后重试')) {
    super(message);
    this.name = 'TimeoutError';
  }
}

export function isTimeoutError(error: unknown): error is RequestTimeoutError {
  return error instanceof RequestTimeoutError;
}

function abortError(): Error {
  return new DOMException('请求已取消', 'AbortError');
}

/** 多步请求/分页遍历在步骤之间检查外部取消信号，抛出标准 AbortError。 */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

/**
 * 同一 AbortController 同时承载超时与外部取消：只有超时会被转换成 RequestTimeoutError，
 * 外部取消原样抛出 AbortError（React Query 据此丢弃过期结果，不重试）。
 * 手动监听而不是 AbortSignal.any，兼容尚未支持 AbortSignal.any 的浏览器。
 */
async function withTimeout<T>(
  timeoutMs: number,
  timeoutMessage: string,
  task: (signal: AbortSignal) => Promise<T>,
  externalSignal?: AbortSignal,
): Promise<T> {
  throwIfAborted(externalSignal);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const abortFromExternal = () => controller.abort();
  externalSignal?.addEventListener('abort', abortFromExternal, { once: true });
  try {
    return await task(controller.signal);
  } catch (error) {
    if (timedOut) throw new RequestTimeoutError(localize(timeoutMessage));
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', abortFromExternal);
  }
}

/** 带超时的原始 fetch（用于浏览器直传 S3 等不走业务信封的请求）；init.signal 可取消。 */
export function fetchWithTimeout(
  input: string | URL,
  init: RequestInit = {},
  timeoutMs: number = REQUEST_TIMEOUT_MS,
  timeoutMessage = '请求超时，请稍后重试',
): Promise<Response> {
  return withTimeout(
    timeoutMs,
    timeoutMessage,
    (signal) => fetch(input, { ...init, signal }),
    init.signal ?? undefined,
  );
}

function buildUrl(path: string, query?: Query): string {
  const url = new URL(`${API_BASE}${path}`, window.location.origin);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

/** 统一请求：解 `{statuscode, body}` / `{statuscode, error_message}` 信封，回 ETag。 */
export async function request<T>(
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<ApiResponse<T>> {
  throwIfAborted(options.signal);
  const url = buildUrl(path, options.query);
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  const baseHeaders = new Headers(options.headers);
  if (options.body !== undefined) baseHeaders.set('Content-Type', 'application/json');

  let token: string | null = null;
  if (!options.anonymous) {
    token = await getAccessTokenAsync();
    if (token) baseHeaders.set('Authorization', `Bearer ${token}`);
  }

  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  // fetch 与 response.text() 共用同一个超时：响应头先到但正文卡住也会超时。
  const attempt = (authToken: string | null) =>
    withTimeout(timeoutMs, '请求超时，请稍后重试', async (signal) => {
      const headers = new Headers(baseHeaders);
      if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
      const response = await fetch(url, { method, headers, body, signal });
      const text = await response.text();
      return { response, text };
    }, options.signal);

  let { response, text } = await attempt(token);
  if (response.status === 401 && !options.anonymous) {
    // token 可能刚过期的边界情况，或多标签页轮换竞态：换一次 token 再重试。
    const next = await recoverSession(token);
    if (next && next !== token) ({ response, text } = await attempt(next));
  }

  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  const errorEnvelope = payload as {
    error_message?: string;
    message?: string;
    error_code?: string;
    code?: string;
  } | null;
  const serverMessage = errorEnvelope?.error_message ?? errorEnvelope?.message;
  const serverCode = errorEnvelope?.error_code ?? errorEnvelope?.code;

  if (response.status === 401) {
    // 网关 401 通常无 error_message；Lambda 返回的 AUTH_TOKEN_STALE（改密 / 注册表
    // 变更）带统一文案，统一按「账号状态已变更」提示后回登录。
    const stale =
      serverCode === 'AUTH_TOKEN_STALE' ||
      serverCode === 'AUTH_WRONG_TOKEN_TYPE' ||
      serverMessage === AUTH_SESSION_STALE_MESSAGE;
    onUnauthorized(stale ? 'account-changed' : undefined);
  }
  if (response.status === 428) onPasswordChangeRequired();
  if (
    response.status === 403 &&
    !options.anonymous &&
    isAccountDisabledError(response.status, serverMessage, serverCode)
  ) {
    onAccountDisabled();
  }

  if (!response.ok) {
    const message =
      serverMessage ?? localizeVars('请求失败（{status}）', { status: response.status });
    // 错误码不随响应下发（见 04-接口文档），code 仅保留自行构造错误的 mock 使用；
    // body / etag 原样保留，调用方仍按 status + error_message 处理。
    throw new ApiError(response.status, message, undefined, payload, response.headers.get('etag'));
  }

  const envelope = payload as { statuscode?: number; body?: T } | null;
  const data = envelope && typeof envelope === 'object' && 'statuscode' in envelope
    ? (envelope.body as T)
    : (payload as T);

  return { data, etag: response.headers.get('etag'), status: response.status };
}
