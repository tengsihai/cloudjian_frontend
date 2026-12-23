export type ErrorReportKind = 'error' | 'unhandledrejection' | 'route-error';

export interface ErrorReportContext {
  source?: string;
  lineno?: number;
  colno?: number;
}

export interface ErrorReportPayload {
  event_id: string;
  kind: ErrorReportKind;
  message: string;
  stack?: string;
  source?: string;
  lineno?: number;
  colno?: number;
  page: string;
  timestamp: string;
  release?: string;
  build_time?: string;
  user_agent?: string;
}

export type ErrorReportTransport = (
  endpoint: string,
  body: string,
  payload: ErrorReportPayload,
) => void | Promise<void>;

export interface ErrorReporterOptions {
  endpoint?: string;
  transport?: ErrorReportTransport;
  now?: () => number;
  maxReports?: number;
  dedupeWindowMs?: number;
}

const DEFAULT_MAX_REPORTS = 20;
const DEFAULT_DEDUPE_WINDOW_MS = 10_000;
const MESSAGE_LIMIT = 1000;
const STACK_LIMIT = 4000;

function normalizeEndpoint(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  return '';
}

function nowMs(): number {
  return Date.now();
}

function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `err-${nowMs().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function currentPage(): string {
  if (typeof window === 'undefined') return '';
  return window.location.pathname;
}

function stripUrlQuery(raw: string): string {
  try {
    const base = typeof window !== 'undefined' ? window.location.href : 'http://localhost/';
    const url = new URL(raw, base);
    return `${url.origin}${url.pathname}`;
  } catch {
    return raw.split(/[?#]/, 1)[0] ?? '';
  }
}

function sanitizeStack(stack: string): string {
  return stack
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/https?:\/\/[^\s)]+/g, (url) => {
      const cut = url.search(/[?#]/);
      return cut === -1 ? url : url.slice(0, cut);
    })
    .slice(0, STACK_LIMIT);
}

function errorDetails(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    return { message: error.message || error.name || 'Error', stack: error.stack };
  }
  if (typeof error === 'string') return { message: error };
  if (error && typeof error === 'object') {
    const maybe = error as { message?: unknown; stack?: unknown };
    if (typeof maybe.message === 'string') {
      return {
        message: maybe.message,
        stack: typeof maybe.stack === 'string' ? maybe.stack : undefined,
      };
    }
    try {
      return { message: JSON.stringify(error) };
    } catch {
      return { message: String(error) };
    }
  }
  return { message: String(error ?? 'Unknown error') };
}

function isBenignError(error: unknown, message: string): boolean {
  if (error instanceof Error && error.name === 'AbortError') return true;
  if (
    error &&
    typeof error === 'object' &&
    (error as { name?: unknown }).name === 'AbortError'
  ) {
    return true;
  }
  return /^ResizeObserver loop (?:limit exceeded|completed with undelivered notifications)/i.test(
    message,
  );
}

/** 全局错误上报默认传输：优先 sendBeacon（页面卸载也可发送），失败时退回 keepalive fetch。 */
export function sendErrorReport(endpoint: string, body: string): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      // text/plain 属于 CORS 安全列表类型，避免 beacon 预检失败；接收端按 JSON 解析正文。
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      if (navigator.sendBeacon(endpoint, blob)) return;
    }
  } catch {
    // 继续尝试 fetch。
  }
  try {
    if (typeof fetch === 'function') {
      void fetch(endpoint, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        keepalive: true,
        credentials: 'omit',
        mode: endpoint.startsWith('/') ? 'same-origin' : 'cors',
      }).catch(() => {});
    }
  } catch {
    // 上报失败不能影响页面。
  }
}

export class ErrorReporter {
  private readonly endpoint: string;
  private readonly transport: ErrorReportTransport;
  private readonly now: () => number;
  private readonly maxReports: number;
  private readonly dedupeWindowMs: number;
  private reportCount = 0;
  private readonly seen = new Map<string, number>();
  private cleanup: (() => void) | null = null;

  constructor(options: ErrorReporterOptions = {}) {
    this.endpoint = normalizeEndpoint(options.endpoint);
    this.transport = options.transport ?? sendErrorReport;
    this.now = options.now ?? nowMs;
    this.maxReports = options.maxReports ?? DEFAULT_MAX_REPORTS;
    this.dedupeWindowMs = options.dedupeWindowMs ?? DEFAULT_DEDUPE_WINDOW_MS;
  }

  report(error: unknown, kind: ErrorReportKind = 'error', context: ErrorReportContext = {}): void {
    if (!this.endpoint || this.reportCount >= this.maxReports) return;
    const { message: rawMessage, stack } = errorDetails(error);
    const message = rawMessage.trim() || kind;
    if (isBenignError(error, message)) return;

    const source = context.source ? stripUrlQuery(context.source) : undefined;
    const signature = `${kind}|${message}|${source ?? ''}|${context.lineno ?? ''}|${context.colno ?? ''}`;
    const timestampMs = this.now();
    const previous = this.seen.get(signature);
    if (previous !== undefined && timestampMs - previous < this.dedupeWindowMs) return;
    this.seen.set(signature, timestampMs);
    if (this.seen.size > 100) {
      for (const [key, at] of this.seen) {
        if (timestampMs - at >= this.dedupeWindowMs) this.seen.delete(key);
      }
    }

    this.reportCount += 1;
    const payload: ErrorReportPayload = {
      event_id: randomId(),
      kind,
      message: message.slice(0, MESSAGE_LIMIT),
      stack: stack ? sanitizeStack(stack) : undefined,
      source,
      lineno: context.lineno,
      colno: context.colno,
      page: currentPage(),
      timestamp: new Date(timestampMs).toISOString(),
      release: import.meta.env.VITE_BUILD_SHA || undefined,
      build_time: import.meta.env.VITE_BUILD_TIME || undefined,
      user_agent:
        typeof navigator !== 'undefined' && navigator.userAgent
          ? navigator.userAgent.slice(0, 300)
          : undefined,
    };
    try {
      const body = JSON.stringify(payload);
      const result = this.transport(this.endpoint, body, payload);
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      // 上报失败不能影响页面。
    }
  }

  /** 监听 window 的 error / unhandledrejection；返回取消监听的函数。 */
  install(target: Window = window): () => void {
    this.cleanup?.();
    const onError = (event: ErrorEvent) => {
      const error =
        event.error ?? new Error(event.message || 'Unknown error');
      this.report(error, 'error', {
        source: event.filename || undefined,
        lineno: event.lineno || undefined,
        colno: event.colno || undefined,
      });
    };
    const onRejection = (event: Event) => {
      this.report((event as PromiseRejectionEvent).reason, 'unhandledrejection');
    };
    target.addEventListener('error', onError as EventListener);
    target.addEventListener('unhandledrejection', onRejection as EventListener);
    const cleanup = () => {
      target.removeEventListener('error', onError as EventListener);
      target.removeEventListener('unhandledrejection', onRejection as EventListener);
      if (this.cleanup === cleanup) this.cleanup = null;
    };
    this.cleanup = cleanup;
    return cleanup;
  }
}

export function createErrorReporter(options: ErrorReporterOptions = {}): ErrorReporter {
  return new ErrorReporter(options);
}

const configuredErrorReporter = createErrorReporter({
  endpoint: import.meta.env.VITE_ERROR_REPORT_URL,
});

export function reportError(
  error: unknown,
  kind: ErrorReportKind = 'error',
  context?: ErrorReportContext,
): void {
  configuredErrorReporter.report(error, kind, context);
}

export function installGlobalErrorReporting(): () => void {
  return configuredErrorReporter.install();
}
