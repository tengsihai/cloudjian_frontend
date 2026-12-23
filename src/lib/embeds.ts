import type { FileItem } from './types';

export type EmbedKind = 'iframe' | 'video' | 'audio';
export type MediaKind = 'video' | 'audio';

export const IFRAME_DEFAULT_WIDTH = 640;
export const IFRAME_DEFAULT_HEIGHT = 360;

/** 渲染及插入 IFrame 时统一覆盖 allow，只保留媒体播放、画中画与全屏能力。 */
export const IFRAME_ALLOW_POLICY = 'autoplay; encrypted-media; picture-in-picture; fullscreen';

/**
 * 允许嵌入的域名后缀（精确匹配域名或其子域名）；外部 IFrame 还必须使用 HTTPS。
 * 可通过 VITE_IFRAME_ALLOWED_HOSTS 以逗号分隔追加内部/额外域名。
 */
export const DEFAULT_IFRAME_ALLOWED_DOMAINS = [
  'youtube.com',
  'youtube-nocookie.com',
  'vimeo.com',
  'bilibili.com',
  'v.qq.com',
  'youku.com',
  'iqiyi.com',
  'figma.com',
  'docs.google.com',
  'drive.google.com',
  'codepen.io',
  'jsfiddle.net',
  'github.com',
  'spotify.com',
  'soundcloud.com',
] as const;

function parseAllowedHosts(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((host) => host.trim().toLowerCase().replace(/\.$/, ''))
    .filter(Boolean);
}

const EXTRA_IFRAME_ALLOWED_DOMAINS = parseAllowedHosts(
  import.meta.env.VITE_IFRAME_ALLOWED_HOSTS,
);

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

export function isAllowedIframeUrl(raw: string): boolean {
  const value = raw.trim();
  if (!isHttpUrl(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const allowedDomains = [...DEFAULT_IFRAME_ALLOWED_DOMAINS, ...EXTRA_IFRAME_ALLOWED_DOMAINS];
  const isListed = allowedDomains.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
  if (isListed) return url.protocol === 'https:';
  if (typeof window !== 'undefined') {
    return url.origin === window.location.origin;
  }
  return false;
}

export function normalizeIframeUrl(raw: string): string | null {
  const value = raw.trim();
  return isAllowedIframeUrl(value) ? value : null;
}

export function normalizeMediaUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (fileIdFromEmbedSrc(value)) return value;
  return isHttpUrl(value) ? value : null;
}

export function buildIframeEmbed(url: string): string {
  return `<iframe src="${escapeHtmlAttr(url)}" width="${IFRAME_DEFAULT_WIDTH}" height="${IFRAME_DEFAULT_HEIGHT}" allow="${IFRAME_ALLOW_POLICY}" allowfullscreen></iframe>`;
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
