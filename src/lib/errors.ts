/**
 * 全站统一 API 错误：真实请求（http.ts）与本地 mock 都抛这一类型，
 * 页面按 HTTP 状态码分支（如 412 冲突面板、409 资源忙、413 正文超限），
 * 文案直接展示服务端 error_message（保留到 message）。
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  /** 解析后的响应体 / 响应头 ETag，保留给需要诊断或后续处理的调用方。 */
  readonly body?: unknown;
  readonly etag?: string | null;

  constructor(
    status: number,
    message: string,
    code?: string,
    body?: unknown,
    etag?: string | null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.body = body;
    this.etag = etag;
  }
}

/**
 * 403 ACCOUNT_DISABLED（账号禁用 / 删除中）的识别。
 * 真实接口不随响应下发错误码，只能按错误文案识别；mock 构造的 ApiError 另带 code。
 */
export function isAccountDisabledError(
  status: number,
  message?: string | null,
  code?: string | null,
): boolean {
  if (status !== 403) return false;
  if (code === 'ACCOUNT_DISABLED') return true;
  const text = message ?? '';
  return text.includes('账号已禁用') || text.includes('账号已删除') || text.includes('账号状态已变更');
}
