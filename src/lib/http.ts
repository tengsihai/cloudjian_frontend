import { API_BASE } from './config';
import { getAccessTokenAsync, onAccountDisabled, onPasswordChangeRequired, onUnauthorized, recoverSession } from './auth';
import { ApiError, isAccountDisabledError } from './errors';
import { localizeVars } from './i18n';

type Query = Record<string, string | number | boolean | undefined | null>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
  /** 匿名接口（公开笔记）不附带 Authorization */
  anonymous?: boolean;
}

export interface ApiResponse<T> {
  data: T;
  etag: string | null;
  status: number;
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
  const url = buildUrl(path, options.query);
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  const baseHeaders = new Headers(options.headers);
  if (options.body !== undefined) baseHeaders.set('Content-Type', 'application/json');

  let token: string | null = null;
  if (!options.anonymous) {
    token = await getAccessTokenAsync();
    if (token) baseHeaders.set('Authorization', `Bearer ${token}`);
  }

  const send = (authToken: string | null) => {
    const headers = new Headers(baseHeaders);
    if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
    return fetch(url, { method, headers, body });
  };

  let response = await send(token);
  if (response.status === 401 && !options.anonymous) {
    // token 可能刚过期的边界情况，或多标签页轮换竞态：换一次 token 再重试。
    const next = await recoverSession(token);
    if (next && next !== token) response = await send(next);
  }

  const text = await response.text();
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
      serverMessage === '会话无效或已过期，请重新登录';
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
