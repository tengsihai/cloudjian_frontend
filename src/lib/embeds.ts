import type { FileItem } from './types';

export type EmbedKind = 'iframe' | 'video' | 'audio';
export type MediaKind = 'video' | 'audio';

export const IFRAME_DEFAULT_WIDTH = 640;
export const IFRAME_DEFAULT_HEIGHT = 360;

/** 文件库附件在正文里使用站内路径 `/files/{file_id}`，渲染播放前再换取短期播放地址。 */
export function fileIdFromEmbedSrc(src: string): string | null {
  const match = /^\/files\/([A-Za-z0-9_-]+)(?:[?#].*)?$/.exec(src.trim());
  return match?.[1] ?? null;
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(value.trim());
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function normalizeIframeUrl(raw: string): string | null {
  const value = raw.trim();
  return isHttpUrl(value) ? value : null;
}

export function normalizeMediaUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (fileIdFromEmbedSrc(value)) return value;
  return isHttpUrl(value) ? value : null;
}

export function buildIframeEmbed(url: string): string {
  return `<iframe src="${escapeHtmlAttr(url)}" width="${IFRAME_DEFAULT_WIDTH}" height="${IFRAME_DEFAULT_HEIGHT}" allowfullscreen></iframe>`;
}

export function buildVideoEmbed(src: string): string {
  return `<video src="${escapeHtmlAttr(src)}" controls preload="metadata" playsinline></video>`;
}

export function buildAudioEmbed(src: string): string {
  return `<audio src="${escapeHtmlAttr(src)}" controls preload="metadata"></audio>`;
}

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'ogv', 'mov', 'm4v', 'mkv', 'avi']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus', 'weba']);

const EXTENSION_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  opus: 'audio/ogg',
  weba: 'audio/webm',
};

/** 浏览器 File.type 为空时按扩展名推断常见音视频 MIME，保证上传后能内联播放。 */
export function mimeForFilename(filename: string): string | null {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_MIME[ext] ?? null;
}

/** 根据 MIME 或扩展名判断附件是否可直接作为音频/视频播放。 */
export function mediaKindForFile(file: Pick<FileItem, 'filename' | 'content_type'>): MediaKind | null {
  const contentType = (file.content_type || '').toLowerCase();
  if (contentType.startsWith('video/')) return 'video';
  if (contentType.startsWith('audio/')) return 'audio';
  const extension = file.filename.split('.').pop()?.toLowerCase() ?? '';
  if (VIDEO_EXTENSIONS.has(extension)) return 'video';
  if (AUDIO_EXTENSIONS.has(extension)) return 'audio';
  return null;
}

const FILE_REF_PATTERNS = [
  /\]\(\s*\/files\/([A-Za-z0-9_-]+)(?:[?#][^)]*)?\s*\)/g,
  /\b(?:src|href)\s*=\s*["']\s*\/files\/([A-Za-z0-9_-]+)(?:[?#][^"']*)?["']/gi,
];

/** 从正文提取引用的附件 file_id（Markdown 链接与 HTML src/href），用于 mock 图谱。 */
export function fileIdsInContent(content: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const pattern of FILE_REF_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(content))) {
      const fileId = match[1];
      if (!fileId || seen.has(fileId)) continue;
      seen.add(fileId);
      ids.push(fileId);
      if (ids.length >= 200) return ids;
    }
  }
  return ids;
}

export function buildMediaEmbedForFile(
  file: Pick<FileItem, 'file_id' | 'filename' | 'content_type'>,
): string | null {
  const kind = mediaKindForFile(file);
  if (!kind) return null;
  const src = `/files/${file.file_id}`;
  return kind === 'video' ? buildVideoEmbed(src) : buildAudioEmbed(src);
}
