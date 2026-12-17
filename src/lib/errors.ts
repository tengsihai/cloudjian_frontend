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
