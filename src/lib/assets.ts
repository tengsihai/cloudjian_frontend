import { api } from './api';
import { localize, localizeVars } from './i18n';
import { sanitizeSvg } from './markdown';
import type { ApiOptions } from './types';

export const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
export const MAX_IMAGE_BATCH = 50;

const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

const previewCache = new Map<string, { url: string; expiresAt: number | null }>();
const urlOwners = new Map<string, string>();

/** 记录图片 CDN 地址与 asset_id 的对应关系，便于从正文里的 http 地址反查图片。 */
export function rememberAssetUrl(assetId: string, url: string | null | undefined) {
  if (assetId && url) urlOwners.set(url, assetId);
}

export function assetIdForUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const direct = urlOwners.get(url);
  if (direct) return direct;
  // CDN 地址：/users/{uuid}/assets/public/{note_id}/{asset_id}/{filename}
  const cdn = url.match(/\/assets\/(?:public|private)\/[^/]+\/([0-9A-HJKMNP-TV-Z]{26})\//i);
  return cdn?.[1] ?? null;
}

function extensionOf(filename: string) {
  return filename.split('.').pop()?.toLowerCase() ?? '';
}

export function imageAccept() {
  return 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml,.png,.jpg,.jpeg,.gif,.webp,.svg';
}

/** SVG 不上传图床：读取源码经安全过滤后以 ```svg 代码块嵌入正文。 */
export function isSvgFile(file: File) {
  return extensionOf(file.name) === 'svg' || file.type === 'image/svg+xml';
}

export function validateImageFile(file: File): { ok: true; content_type: string } | { ok: false; message: string } {
  const content_type = CONTENT_TYPES[extensionOf(file.name)] ?? file.type;
  if (!content_type || !Object.values(CONTENT_TYPES).includes(content_type)) {
    return {
      ok: false,
      message: localizeVars('{name} 格式不支持，仅支持 PNG、JPG、GIF、WebP、SVG', {
        name: file.name || localize('图片文件'),
      }),
    };
  }
  if (file.size > MAX_IMAGE_SIZE) {
    return {
      ok: false,
      message: localizeVars('{name} 超过 10MB', { name: file.name || localize('图片文件') }),
    };
  }
  return { ok: true, content_type };
}

export async function prepareImageFile(file: File): Promise<{ file: File; content_type: string }> {
  const validation = validateImageFile(file);
  if (!validation.ok) throw new Error(validation.message);
  if (validation.content_type === 'image/svg+xml') {
    throw new Error(localize('SVG 内容无效'));
  }
  return { file, content_type: validation.content_type };
}

export async function svgFileToMarkdown(file: File): Promise<string> {
  const validation = validateImageFile(file);
  if (!validation.ok) throw new Error(validation.message);
  const source = await file.text();
  const clean = sanitizeSvg(source);
  if (!clean.trim() || !/<svg[\s>]/i.test(clean)) {
    throw new Error(localize('SVG 内容无效'));
  }
  return `\`\`\`svg\n${clean.trim()}\n\`\`\``;
}

export function cacheAssetPreview(
  assetId: string,
  url: string,
  expiresAt?: number | null,
): void {
  if (!url) return;
  previewCache.set(assetId, { url, expiresAt: expiresAt ?? null });
  rememberAssetUrl(assetId, url);
}

export async function resolveAssetPreview(
  assetId: string,
  noteId: string,
): Promise<string | null> {
  const cached = previewCache.get(assetId);
  if (cached && (!cached.expiresAt || cached.expiresAt > Date.now() + 30_000)) {
    return cached.url;
  }
  try {
    const result = await api.getAssetUrl(assetId, noteId);
    if (!result.url) return null;
    cacheAssetPreview(assetId, result.url, result.expires_at);
    return result.url;
  } catch {
    return null;
  }
}

export async function uploadImage(
  file: File,
  input: { note_id: string },
  options?: ApiOptions,
): Promise<{
  filename: string;
  markdown: string;
  asset_id: string | null;
  preview_url: string | null;
  uploaded: boolean;
}> {
  if (isSvgFile(file)) {
    const markdown = await svgFileToMarkdown(file);
    return {
      filename: file.name,
      asset_id: null,
      preview_url: null,
      uploaded: false,
      markdown,
    };
  }
  const prepared = await prepareImageFile(file);
  const presign = await api.presignAsset(
    {
      note_id: input.note_id,
      filename: prepared.file.name,
      content_type: prepared.content_type,
      size: prepared.file.size,
    },
    options,
  );
  const uploaded = await api.uploadMockAsset(presign.asset_id, prepared.file, options);
  const registered = await api.registerAsset(
    {
      note_id: input.note_id,
      asset_id: presign.asset_id,
      key: presign.key,
      etag: uploaded.etag,
      size: prepared.file.size,
      content_type: prepared.content_type,
      preview_url: uploaded.preview_url,
    },
    options,
  );
  // 防御性回收：若上传实现返回了临时 blob 预览但登记后改用服务端地址，释放其内存。
  if (uploaded.preview_url.startsWith('blob:') && registered.preview_url !== uploaded.preview_url) {
    URL.revokeObjectURL(uploaded.preview_url);
  }
  cacheAssetPreview(registered.asset_id, registered.preview_url);
  rememberAssetUrl(registered.asset_id, registered.url);
  // 图片一律公开：正文直接写 CDN 的 http 地址，导出与公开页拿到的也是同一个地址。
  return {
    filename: prepared.file.name,
    asset_id: registered.asset_id,
    preview_url: registered.preview_url,
    uploaded: true,
    markdown: `![${escapeMarkdownAlt(prepared.file.name)}](${registered.url})`,
  };
}

/** 转义 Markdown 图片 alt 中的反斜杠与方括号，避免文件名破坏 `![alt](url)` 语法。 */
export function escapeMarkdownAlt(text: string) {
  return text.replace(/[\\[\]]/g, '\\$&');
}

export async function hydrateAssetImages(
  container: HTMLElement,
  noteId: string,
): Promise<void> {
  const images = Array.from(container.querySelectorAll<HTMLImageElement>('img[data-asset-id]'));
  await Promise.all(
    images.map(async (image) => {
      const assetId = image.dataset.assetId;
      if (!assetId || image.src.startsWith('blob:') || (image.src && !image.src.includes('data:image/gif'))) {
        return;
      }
      const url = await resolveAssetPreview(assetId, noteId);
      if (url) {
        image.src = url;
      } else {
        image.removeAttribute('src');
        image.alt = `${image.alt}${localize('（图片暂不可用）')}`;
      }
    }),
  );
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 从正文中移除一张图片的引用；返回新正文。 */
export function removeImageReference(content: string, src: string) {
  if (!src) return content;
  const pattern = new RegExp(
    `!\\[(?:\\\\.|[^\\]\\\\])*\\]\\(${escapeRegExp(src)}(?:#width=\\d+)?(?:\\s+"[^"]*")?\\)[ \\t]*\\n?`,
    'g',
  );
  let next = content.replace(pattern, '');
  next = next.replace(/\n{3,}/g, '\n\n');
  return content.endsWith('\n') && !next.endsWith('\n') ? `${next}\n` : next;
}

export function insertImageBlocks(
  value: string,
  markdownBlocks: string[],
  start: number,
  end: number,
): { next: string; caret: number; from: number; to: number; insert: string } {
  if (!markdownBlocks.length) {
    return { next: value, caret: end, from: start, to: start, insert: '' };
  }
  const prefix = value.slice(0, start);
  const suffix = value.slice(end);
  const block = markdownBlocks.join('\n\n');
  const padding = prefix.endsWith('\n\n') || prefix === '' ? '' : '\n\n';
  const insert = `${padding}${block}`;
  const next = `${prefix}${insert}${suffix}`;
  const caret = start + insert.length;
  return { next, caret, from: start, to: end, insert };
}
