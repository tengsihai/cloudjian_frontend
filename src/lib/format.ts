import type { UiLang } from './types';

const LOCALE: Record<UiLang, string> = {
  'zh-CN': 'zh-CN',
  en: 'en',
  ja: 'ja',
};

let activeTimeZone: string | null = null;
const validTimeZones = new Map<string, boolean>();

/** 由 PreferencesProvider 同步个人设置里的时区；所有时间展示默认使用该时区。 */
export function setActiveTimeZone(tz?: string | null) {
  activeTimeZone = tz && isValidTimeZone(tz) ? tz : null;
}

function isValidTimeZone(tz: string): boolean {
  const cached = validTimeZones.get(tz);
  if (cached !== undefined) return cached;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
    validTimeZones.set(tz, true);
    return true;
  } catch {
    validTimeZones.set(tz, false);
    return false;
  }
}

function zoneOption(tz?: string | null): { timeZone?: string } {
  const zone = tz ?? activeTimeZone;
  return zone && isValidTimeZone(zone) ? { timeZone: zone } : {};
}

export function formatTime(
  ts: number | null | undefined,
  lang: UiLang = 'zh-CN',
  tz?: string | null,
) {
  if (!ts) return '—';
  const date = new Date(ts);
  const now = new Date();
  const options = zoneOption(tz);
  const dayFormat = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...options,
  });
  const sameDay = dayFormat.format(date) === dayFormat.format(now);
  if (sameDay) {
    return new Intl.DateTimeFormat(LOCALE[lang], {
      hour: '2-digit',
      minute: '2-digit',
      ...options,
    }).format(date);
  }
  return new Intl.DateTimeFormat(LOCALE[lang], {
    month: '2-digit',
    day: '2-digit',
    ...options,
  }).format(date);
}

export function formatDateTime(
  ts: number | null | undefined,
  lang: UiLang = 'zh-CN',
  tz?: string | null,
) {
  if (!ts) return '—';
  return new Intl.DateTimeFormat(LOCALE[lang], {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    ...zoneOption(tz),
  }).format(new Date(ts));
}

export function formatBytes(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function percent(done: number, total: number) {
  if (!total) return 0;
  return Math.min(100, Math.round((done / total) * 100));
}

/** Markdown 源文件大小（字节），用于文档信息展示。 */
export function markdownSize(content: string) {
  return new TextEncoder().encode(content ?? '').length;
}

export function formatDocSize(content: string) {
  const size = markdownSize(content);
  if (size < 1024) return `${size} B`;
  return `${(size / 1024).toFixed(1)} KB`;
}

/**
 * 取正文第一行作为文档标题：跳过空行与围栏，去掉 Markdown 标记后截断。
 * 没有任何可用行时返回 fallback。
 */
export function titleFromMarkdown(content: string, fallback: string) {
  for (const raw of (content ?? '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    if (/^(```|~~~)/.test(line)) continue;
    if (/^([-*_])\1{2,}$/.test(line)) continue;
    line = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s*/, '')
      .replace(/^([-*+]|\d+\.)\s+/, '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`{1,3}/g, '')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/~~(.*?)~~/g, '$1')
      .replace(/(\*|_)(.*?)\1/g, '$2')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (line) return line.slice(0, 120);
  }
  return fallback;
}

export function downloadUrl(url: string, filename?: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  if (filename) anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.click();
}

/** 下载内存 Blob：延迟回收 Object URL，避免旧 Safari 在点击后立即释放导致取消下载。 */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  downloadUrl(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
