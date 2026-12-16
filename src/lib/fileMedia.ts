import { api } from './api';
import { localize } from './i18n';

interface CachedFileUrl {
  url: string;
  expiresAt: number | null;
}

const fileUrlCache = new Map<string, CachedFileUrl>();

export function forgetFileUrl(fileId: string) {
  fileUrlCache.delete(fileId);
}

/** 将文件库里的音视频附件换取可内联播放的短期地址；同一附件复用缓存。 */
export async function resolveFileMediaUrl(fileId: string): Promise<string | null> {
  const cached = fileUrlCache.get(fileId);
  if (cached && (!cached.expiresAt || cached.expiresAt > Date.now() + 30_000)) {
    return cached.url;
  }
  try {
    const result = await api.getFileUrl(fileId, { inline: true });
    if (!result.url) return null;
    fileUrlCache.set(fileId, { url: result.url, expiresAt: result.expires_at ?? null });
    return result.url;
  } catch {
    return null;
  }
}

function mediaHost(node: HTMLElement) {
  return node.tagName.toLowerCase() === 'source'
    ? (node.closest('video,audio') as HTMLElement | null)
    : node;
}

function markUnavailable(node: HTMLElement) {
  const host = mediaHost(node);
  if (!host) return;
  host.setAttribute('data-media-unavailable', 'true');
  if (host.nextElementSibling?.classList.contains('md-media-error')) return;
  const note = document.createElement('div');
  note.className = 'md-media-error';
  note.textContent = localize('媒体暂不可用');
  host.insertAdjacentElement('afterend', note);
}

function clearUnavailable(node: HTMLElement) {
  const host = mediaHost(node);
  if (!host) return;
  host.removeAttribute('data-media-unavailable');
  if (host.nextElementSibling?.classList.contains('md-media-error')) {
    host.nextElementSibling.remove();
  }
}

/**
 * 渲染后的正文里，带 `data-file-id` 的 video/audio/source 需要先换取播放地址再设置 src，
 * 避免浏览器直接请求 /files/{id} 页面路由导致无法播放。
 */
export async function hydrateFileMedia(
  container: HTMLElement,
  options: { skipFetch?: boolean } = {},
): Promise<void> {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-file-id]'));
  if (!nodes.length) return;
  if (options.skipFetch) {
    nodes.forEach(markUnavailable);
    return;
  }
  const pending = new Map<string, Promise<string | null>>();
  await Promise.all(
    nodes.map(async (node) => {
      const fileId = node.dataset.fileId?.trim();
      if (!fileId) return;
      let promise = pending.get(fileId);
      if (!promise) {
        promise = resolveFileMediaUrl(fileId);
        pending.set(fileId, promise);
      }
      const url = await promise;
      if (!url) {
        markUnavailable(node);
        return;
      }
      clearUnavailable(node);
      const tag = node.tagName.toLowerCase();
      if (tag === 'source') {
        if (node.getAttribute('src') === url) return;
        node.setAttribute('src', url);
        const media = node.closest('video,audio') as HTMLMediaElement | null;
        media?.load();
        return;
      }
      if (tag === 'video' || tag === 'audio') {
        const media = node as HTMLMediaElement;
        if (media.getAttribute('src') !== url) {
          media.setAttribute('src', url);
          media.load();
        }
      }
    }),
  );
}
