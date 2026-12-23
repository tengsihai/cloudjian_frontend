export const MIN_IMAGE_WIDTH = 40;
export const MAX_IMAGE_WIDTH = 4000;

export interface ImageSourceParts {
  src: string;
  width: number | null;
}

/** 图片地址用 `#width=NNN` 片段记录拖拽调整后的显示宽度，不改变图片实际请求地址。 */
export function parseImageSrc(value: string): ImageSourceParts {
  const match = /^(.*?)#width=(\d+)$/.exec(value);
  if (!match) return { src: value, width: null };
  const width = clampImageWidth(Number(match[2]));
  if (!width) return { src: value, width: null };
  return { src: match[1], width };
}

export function clampImageWidth(width: number): number {
  if (!Number.isFinite(width)) return MIN_IMAGE_WIDTH;
  return Math.max(MIN_IMAGE_WIDTH, Math.min(MAX_IMAGE_WIDTH, Math.round(width)));
}

export function withImageWidth(src: string, width: number): string {
  const base = parseImageSrc(src).src;
  return `${base}#width=${clampImageWidth(width)}`;
}

const IMAGE_MARKDOWN_RE = /!\[((?:\\.|[^\]\\])*)\]\(([^)\s]+)(\s+"[^"]*")?\)/g;

/** 在正文中按图片地址与 alt 找到 Markdown 图片引用并替换其宽度片段。 */
export function replaceImageWidthInMarkdown(
  content: string,
  src: string,
  alt: string,
  width: number,
): { next: string; from: number; to: number; insert: string } | null {
  const target = parseImageSrc(src).src;
  IMAGE_MARKDOWN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  let fallback: RegExpExecArray | null = null;
  while ((match = IMAGE_MARKDOWN_RE.exec(content))) {
    if (parseImageSrc(match[2]).src !== target) continue;
    if (match[1] === alt) {
      const from = match.index;
      const insert = `![${match[1]}](${withImageWidth(match[2], width)}${match[3] ?? ''})`;
      const to = from + match[0].length;
      return { next: `${content.slice(0, from)}${insert}${content.slice(to)}`, from, to, insert };
    }
    if (!fallback) fallback = match;
  }
  if (!fallback) return null;
  const from = fallback.index;
  const insert = `![${fallback[1]}](${withImageWidth(fallback[2], width)}${fallback[3] ?? ''})`;
  const to = from + fallback[0].length;
  return { next: `${content.slice(0, from)}${insert}${content.slice(to)}`, from, to, insert };
}

/** 把一段完整的行内 Markdown 图片语法（`![alt](url "title")`）改写成指定宽度。 */
export function rewriteImageMarkdownWidth(source: string, width: number): string | null {
  const match = /^(!\[(?:\\.|[^\]\\])*\]\()([^)\s]+)((?:\s+"[^"]*")?\))$/.exec(source);
  if (!match) return null;
  return `${match[1]}${withImageWidth(match[2], width)}${match[3]}`;
}
