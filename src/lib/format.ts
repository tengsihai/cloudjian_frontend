import type { UiLang } from './types';

const LOCALE: Record<UiLang, string> = {
  'zh-CN': 'zh-CN',
  en: 'en',
  ja: 'ja',
};

export function formatTime(ts: number | null | undefined, lang: UiLang = 'zh-CN') {
  if (!ts) return '—';
  const date = new Date(ts);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return new Intl.DateTimeFormat(LOCALE[lang], {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }
  return new Intl.DateTimeFormat(LOCALE[lang], {
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatDateTime(ts: number | null | undefined, lang: UiLang = 'zh-CN') {
  if (!ts) return '—';
  return new Intl.DateTimeFormat(LOCALE[lang], {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts));
}

export function formatBytes(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function initials(name: string) {
  return name
    .split(/[.\s_-]/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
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

/**
 * 标题已是独立字段：旧笔记正文首行可能还留着 `# 标题`。
 * 只有该行与标题一致（或标题为空）时才移除，避免误删正文里的小标题。
 */
export function stripLeadingTitleHeading(content: string, title: string) {
  const expected = title.trim();
  const lines = (content ?? '').replace(/\r\n/g, '\n').split('\n');
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start += 1;
  if (start < lines.length && /^#(?:\s|$)/.test(lines[start])) {
    const heading = lines[start].replace(/^#\s*/, '').trim();
    if (!expected || heading === expected) {
      start += 1;
      while (start < lines.length && !lines[start].trim()) start += 1;
      return lines.slice(start).join('\n').replace(/\n+$/, '');
    }
  }
  return content;
}

export function downloadUrl(url: string, filename?: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  if (filename) anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.click();
}
