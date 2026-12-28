import { RangeSetBuilder, type ChangeSet } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import * as katex from 'katex';
import 'katex/contrib/mhchem';
import { hydrateMermaid } from './mermaid';
import { parseWikiLink } from './wikiLinks';
import { localize } from './i18n';
import { assetIdForUrl, resolveAssetPreview } from './assets';
import { useRealApi } from './config';
import { clampImageWidth, parseImageSrc } from './imageSize';
import { hydrateFileMedia } from './fileMedia';
import { MARK_COLOR_PATTERN, sanitizeEmbedHtml, sanitizeInlineHtml } from './markdown';
import { CALLOUT_META, calloutIconPath, parseCalloutHeader, type CalloutType } from './callouts';
import { findEmojiShortcodes } from './emoji';
import { parseMindMapSource, sanitizeMindMapDoc } from './mindmap';
import { createMindMap } from './mindmapView';
import { createCodeCopyButton } from './codeCopy';
import type MindMap from 'simple-mind-map';
import { __iconNode as maximizeIconNode } from 'lucide-react/dist/esm/icons/maximize-2.js';
import { __iconNode as xIconNode } from 'lucide-react/dist/esm/icons/x.js';

export interface LivePreviewHandlers {
  /** 通过回调读取当前笔记 ID：本地新笔记首次保存后 id 会变化，避免重建编辑器扩展。 */
  getNoteId: () => string;
  onFullscreen: (src: string, alt: string) => void;
  onDelete: (src: string, alt: string, assetId: string | null) => void;
  /** 仅 owner 可删除图片；共享 edit / read 只保留全屏预览按钮。 */
  canDelete?: boolean;
  onResize?: (from: number, to: number, src: string, alt: string, width: number) => void;
  onEditMindmap?: (source: string) => void;
  onWikiLink?: (target: string) => void;
}

type IconNode = ReadonlyArray<readonly [string, Record<string, string>]>;

/** 把 lucide 的 iconNode 渲染成独立 SVG，供 CodeMirror widget 这类非 React DOM 使用。 */
function iconSvg(node: IconNode, size = 14) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  node.forEach(([tag, attrs]) => {
    const child = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (key !== 'key') child.setAttribute(key, value);
    });
    svg.appendChild(child);
  });
  return svg;
}

interface Entry {
  from: number;
  to: number;
  decoration: Decoration;
}

interface RefDef {
  url: string;
  title?: string;
}

interface MathBlock {
  start: number;
  end: number;
  from: number;
  to: number;
  tex: string;
}

type FullscreenHandler = (src: string, alt: string) => void;
type DeleteHandler = (src: string, alt: string, assetId: string | null) => void;

class TextWidget extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly className: string,
  ) {
    super();
  }

  eq(other: TextWidget) {
    return other.text === this.text && other.className === this.className;
  }

  toDOM() {
    const span = document.createElement('span');
    span.className = this.className;
    span.textContent = this.text;
    return span;
  }

  ignoreEvent() {
    return true;
  }
}

function calloutIconSvgElement(type: CalloutType, size = 16) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', calloutIconPath(type));
  svg.appendChild(path);
  return svg;
}

class CalloutBadgeWidget extends WidgetType {
  constructor(
    private readonly type: CalloutType,
    private readonly label: string,
  ) {
    super();
  }

  eq(other: CalloutBadgeWidget) {
    return other.type === this.type && other.label === this.label;
  }

  toDOM() {
    const wrap = document.createElement('span');
    wrap.className = 'cm-lp-callout-badge';
    wrap.appendChild(calloutIconSvgElement(this.type));
    if (this.label) {
      const text = document.createElement('span');
      text.className = 'cm-lp-callout-label';
      text.textContent = this.label;
      wrap.appendChild(text);
    }
    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

class CodeCopyWidget extends WidgetType {
  constructor(private readonly code: string) {
    super();
  }

  eq(other: CodeCopyWidget) {
    return other.code === this.code;
  }

  toDOM() {
    const button = createCodeCopyButton(() => this.code);
    button.classList.add('cm-lp-code-copy');
    return button;
  }

  ignoreEvent() {
    return true;
  }
}

class TaskWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly from: number,
    private readonly markerStart: number,
    private readonly view: EditorView,
  ) {
    super();
  }

  eq(other: TaskWidget) {
    return other.checked === this.checked && other.from === this.from;
  }

  toDOM() {
    const label = document.createElement('label');
    label.className = 'cm-lp-task';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = this.checked;
    input.addEventListener('change', () => {
      // 防抖重建前的 150ms 窗口内，装饰已随文档映射平移，但 widget 构造期偏移是旧的。
      // 用 DOM 反查当前偏移，并校验切片确实是任务复选框，失配就放弃本次点击。
      let from = this.from;
      try {
        const anchor = this.view.posAtDOM(label);
        if (Number.isFinite(anchor)) from = anchor + (this.from - this.markerStart);
      } catch {
        // widget 已脱离编辑器 DOM，退回构造期偏移，由下方切片校验兜底。
      }
      const to = from + 3;
      const slice = this.view.state.sliceDoc(from, to);
      if (slice !== '[ ]' && slice !== '[x]' && slice !== '[X]') return;
      const insert = input.checked ? '[x]' : '[ ]';
      this.view.dispatch({ changes: { from, to, insert } });
    });
    label.appendChild(input);
    return label;
  }

  ignoreEvent() {
    return true;
  }
}

class MathWidget extends WidgetType {
  constructor(
    private readonly tex: string,
    private readonly display: boolean,
  ) {
    super();
  }

  eq(other: MathWidget) {
    return other.tex === this.tex && other.display === this.display;
  }

  toDOM() {
    const node = document.createElement(this.display ? 'div' : 'span');
    node.className = this.display ? 'cm-lp-math-block' : 'cm-lp-math-inline';
    try {
      katex.render(this.tex, node, { displayMode: this.display, throwOnError: false });
    } catch {
      node.textContent = this.display ? `$$${this.tex}$$` : `$${this.tex}$`;
    }
    return node;
  }

  ignoreEvent() {
    return true;
  }
}

class WikiLinkWidget extends WidgetType {
  constructor(
    private readonly target: string,
    private readonly label: string,
    private readonly onOpen: (target: string) => void,
  ) {
    super();
  }

  eq(other: WikiLinkWidget) {
    return other.target === this.target && other.label === this.label;
  }

  toDOM() {
    const link = document.createElement('a');
    link.className = 'cm-lp-wiki-link';
    link.href = '#';
    link.textContent = this.label;
    link.title = this.target;
    link.addEventListener('mousedown', (event) => event.preventDefault());
    link.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.onOpen(this.target);
    });
    return link;
  }

  ignoreEvent() {
    return true;
  }
}

class MermaidWidget extends WidgetType {
  private disposed = false;

  constructor(private readonly source: string) {
    super();
  }

  eq(other: MermaidWidget) {
    return other.source === this.source;
  }

  toDOM() {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-mermaid';
    const holder = document.createElement('div');
    holder.className = 'md-mermaid';
    holder.dataset.mermaid = encodeURIComponent(this.source);
    wrap.appendChild(holder);
    window.requestAnimationFrame(() => {
      if (this.disposed || !holder.isConnected) return;
      const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
      void hydrateMermaid(wrap, theme);
    });
    return wrap;
  }

  destroy() {
    this.disposed = true;
  }

  ignoreEvent() {
    return true;
  }
}

class MindmapWidget extends WidgetType {
  private map: MindMap | null = null;
  private disposed = false;

  constructor(
    private readonly source: string,
    private readonly onEdit?: (source: string) => void,
  ) {
    super();
  }

  eq(other: MindmapWidget) {
    return other.source === this.source;
  }

  toDOM() {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-mindmap';
    const parsed = parseMindMapSource(this.source);
    if (!parsed) {
      wrap.textContent = localize('思维导图数据无效');
      wrap.classList.add('md-mindmap-invalid');
      return wrap;
    }
    const holder = document.createElement('div');
    holder.className = 'cm-lp-mindmap-canvas';
    wrap.appendChild(holder);
    if (this.onEdit) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'cm-lp-mindmap-edit';
      edit.title = localize('编辑思维导图');
      edit.setAttribute('aria-label', localize('编辑思维导图'));
      edit.textContent = localize('编辑');
      edit.addEventListener('mousedown', (event) => event.preventDefault());
      edit.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.onEdit?.(this.source);
      });
      wrap.appendChild(edit);
    }
    window.requestAnimationFrame(() => {
      if (this.disposed || !holder.isConnected) return;
      void createMindMap(holder, sanitizeMindMapDoc(parsed), { readonly: true })
        .then((map) => {
          if (this.disposed || !holder.isConnected) {
            map.destroy();
            return;
          }
          this.map = map;
        })
        .catch(() => {
          if (this.disposed) return;
          wrap.textContent = localize('思维导图渲染失败');
          wrap.classList.add('md-mindmap-invalid');
        });
    });
    return wrap;
  }

  destroy() {
    this.disposed = true;
    this.map?.destroy();
    this.map = null;
  }

  ignoreEvent() {
    return false;
  }
}

class HtmlWidget extends WidgetType {
  constructor(private readonly html: string) {
    super();
  }

  eq(other: HtmlWidget) {
    return other.html === this.html;
  }

  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-lp-html';
    span.innerHTML = sanitizeInlineHtml(this.html);
    return span;
  }

  ignoreEvent() {
    return true;
  }
}

class EmbedWidget extends WidgetType {
  private disposed = false;

  constructor(private readonly source: string) {
    super();
  }

  eq(other: EmbedWidget) {
    return other.source === this.source;
  }

  toDOM() {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-embed';
    wrap.innerHTML = sanitizeEmbedHtml(this.source);
    wrap.contentEditable = 'false';
    const media = wrap.querySelector<HTMLElement>('iframe,video,audio');
    const hasSource =
      !!media &&
      (media.tagName.toLowerCase() === 'iframe'
        ? media.hasAttribute('src')
        : media.hasAttribute('src') ||
          media.hasAttribute('data-file-id') ||
          Array.from(media.querySelectorAll('source')).some(
            (source) => source.hasAttribute('src') || source.hasAttribute('data-file-id'),
          ));
    if (!media || !hasSource) {
      wrap.textContent = localize('无法嵌入：请检查嵌入地址');
      wrap.classList.add('md-embed-invalid');
      return wrap;
    }
    window.requestAnimationFrame(() => {
      if (this.disposed || !wrap.isConnected) return;
      void hydrateFileMedia(wrap);
    });
    return wrap;
  }

  destroy() {
    this.disposed = true;
  }

  ignoreEvent() {
    return true;
  }
}

class FootnoteRefWidget extends WidgetType {
  constructor(
    private readonly label: string,
    private readonly text: string,
  ) {
    super();
  }

  eq(other: FootnoteRefWidget) {
    return other.label === this.label && other.text === this.text;
  }

  toDOM() {
    const sup = document.createElement('sup');
    sup.className = 'cm-lp-footnote';
    sup.textContent = this.label;
    if (this.text) sup.title = this.text;
    return sup;
  }

  ignoreEvent() {
    return true;
  }
}

class ImageWidget extends WidgetType {
  private cleanupDrag: (() => void) | null = null;

  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly assetId: string | null,
    private readonly getNoteId: () => string,
    private readonly onFullscreen: FullscreenHandler,
    private readonly onDelete: DeleteHandler,
    private readonly width: number | null,
    private readonly from: number,
    private readonly to: number,
    private readonly canDelete: boolean,
    private readonly onResize?: (from: number, to: number, src: string, alt: string, width: number) => void,
  ) {
    super();
  }

  eq(other: ImageWidget) {
    return (
      other.src === this.src &&
      other.alt === this.alt &&
      other.width === this.width &&
      other.from === this.from &&
      other.to === this.to &&
      other.canDelete === this.canDelete
    );
  }

  toDOM() {
    const wrap = document.createElement('span');
    wrap.className = 'cm-lp-image';
    const image = document.createElement('img');
    image.alt = this.alt;
    image.draggable = false;
    if (this.width) {
      image.style.width = `${this.width}px`;
      // 显式宽度下取消 max-height，避免高度被单独截断后图片比例失真。
      image.style.maxHeight = 'none';
    }
    if (this.assetId && !useRealApi) {
      void resolveAssetPreview(this.assetId, this.getNoteId()).then((url) => {
        if (url) image.src = url;
      });
    } else {
      image.src = this.src;
    }

    const actions = document.createElement('span');
    actions.className = 'cm-lp-image-actions';
    const full = document.createElement('button');
    full.type = 'button';
    full.replaceChildren(iconSvg(maximizeIconNode));
    full.title = localize('全屏预览');
    full.setAttribute('aria-label', localize('全屏预览'));
    full.addEventListener('mousedown', (event) => event.preventDefault());
    full.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.onFullscreen(image.src || this.src, this.alt);
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.replaceChildren(iconSvg(xIconNode));
    remove.title = localize('删除图片');
    remove.setAttribute('aria-label', localize('删除图片'));
    remove.addEventListener('mousedown', (event) => event.preventDefault());
    remove.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.onDelete(this.src, this.alt, this.assetId);
    });
    if (this.canDelete) {
      actions.append(full, remove);
    } else {
      actions.append(full);
    }
    wrap.append(image, actions);

    if (this.onResize) {
      const handle = document.createElement('span');
      handle.className = 'cm-lp-image-resize';
      handle.title = localize('拖拽调整大小');
      handle.setAttribute('aria-label', localize('拖拽调整大小'));
      handle.addEventListener('mousedown', (event) => event.preventDefault());
      handle.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      handle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startWidth = Math.round(image.getBoundingClientRect().width);
        let nextWidth = startWidth;
        let moved = false;
        let began = false;
        wrap.classList.add('cm-lp-image-resizing');
        const onMove = (moveEvent: PointerEvent) => {
          const delta = moveEvent.clientX - startX;
          if (delta === 0) return;
          moved = true;
          nextWidth = clampImageWidth(startWidth + delta);
          if (!began) {
            // 第一次真正移动时才取消 max-height 并锁定当前显示宽度，避免比例突变。
            began = true;
            image.style.maxHeight = 'none';
            image.style.width = `${startWidth}px`;
          }
          image.style.width = `${nextWidth}px`;
        };
        const finish = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', finish);
          window.removeEventListener('pointercancel', finish);
          this.cleanupDrag = null;
          wrap.classList.remove('cm-lp-image-resizing');
          if (moved && nextWidth !== startWidth) {
            this.onResize?.(this.from, this.to, this.src, this.alt, nextWidth);
          }
        };
        this.cleanupDrag?.();
        this.cleanupDrag = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', finish);
          window.removeEventListener('pointercancel', finish);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
      });
      wrap.appendChild(handle);
    }
    return wrap;
  }

  destroy() {
    this.cleanupDrag?.();
    this.cleanupDrag = null;
  }

  ignoreEvent() {
    return true;
  }
}

interface LineInfo {
  text: string;
  from: number;
  to: number;
}

const MATH_FENCE_LANGUAGES = new Set(['math', 'latex', 'tex']);
const MERMAID_FENCE_LANGUAGES = new Set(['mermaid']);

function isTableRow(text: string) {
  return text.includes('|') && !/^\s*(```|~~~)/.test(text);
}

function isTableSeparator(text: string) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(text);
}

/** 表格交给 codemirror-markdown-tables 渲染；这里只收集范围，避免行内装饰与之冲突。 */
function collectTableBlocks(lines: LineInfo[]) {
  const blocks: Array<{ start: number; end: number; from: number; to: number }> = [];
  for (let index = 0; index < lines.length - 1; index += 1) {
    if (!isTableRow(lines[index].text) || !isTableSeparator(lines[index + 1].text)) continue;
    let end = index + 2;
    while (end < lines.length && isTableRow(lines[end].text)) end += 1;
    blocks.push({
      start: index + 1,
      end,
      from: lines[index].from,
      to: lines[end - 1].to,
    });
    index = end - 1;
  }
  return blocks;
}

/** 提示块：> [!TYPE] 起始，后续连续 `>` 行属于同一块；按行号索引。 */
function collectCallouts(lines: LineInfo[]) {
  const map = new Map<number, { type: CalloutType; start: number; end: number }>();
  const fenced = fenceLineNumbers(collectFenceBlocks(lines), lines.length);
  for (let index = 0; index < lines.length; index += 1) {
    const text = lines[index].text;
    if (fenced.has(index + 1)) continue;
    const header = parseCalloutHeader(text);
    if (!header) continue;
    let end = index;
    while (end + 1 < lines.length && /^[ \t]{0,3}>/.test(lines[end + 1].text)) end += 1;
    const info = { type: header.type, start: index + 1, end: end + 1 };
    for (let row = index; row <= end; row += 1) map.set(row + 1, info);
    index = end;
  }
  return map;
}

interface FenceOpen {
  char: '`' | '~';
  length: number;
  info: string;
}

interface FenceBlock {
  /** 1-based 起始围栏行号。 */
  start: number;
  /** 1-based 结束围栏行号；未闭合时为 lines.length + 1（排他上界）。 */
  end: number;
  closed: boolean;
  from: number;
  to: number;
  open: FenceOpen;
}

function parseFenceOpen(text: string): FenceOpen | null {
  const match = /^\s*(`{3,}|~{3,})(.*)$/.exec(text);
  if (!match) return null;
  const marker = match[1];
  // CommonMark：反引号围栏的 info 字符串不能再含反引号。
  if (marker[0] === '`' && match[2].includes('`')) return null;
  return { char: marker[0] as '`' | '~', length: marker.length, info: match[2].trim() };
}

function isFenceClose(text: string, open: FenceOpen): boolean {
  const match = /^\s*(`{3,}|~{3,})\s*$/.exec(text);
  return !!match && match[1][0] === open.char && match[1].length >= open.length;
}

/** 按 CommonMark 围栏长度配对，支持 ```` 内嵌 ``` 与未闭合围栏。 */
function collectFenceBlocks(lines: LineInfo[]): FenceBlock[] {
  const blocks: FenceBlock[] = [];
  let openIndex = -1;
  let open: FenceOpen | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    if (openIndex < 0) {
      const parsed = parseFenceOpen(lines[index].text);
      if (parsed) {
        openIndex = index;
        open = parsed;
      }
      continue;
    }
    if (isFenceClose(lines[index].text, open!)) {
      blocks.push({
        start: openIndex + 1,
        end: index + 1,
        closed: true,
        from: lines[openIndex].from,
        to: lines[index].to,
        open: open!,
      });
      openIndex = -1;
      open = null;
    }
  }
  if (openIndex >= 0) {
    blocks.push({
      start: openIndex + 1,
      end: lines.length + 1,
      closed: false,
      from: lines[openIndex].from,
      to: lines[lines.length - 1].to,
      open: open!,
    });
  }
  return blocks;
}

/** 1-based 行号集合：围栏起止行与内容行。 */
function fenceLineNumbers(blocks: FenceBlock[], lineCount: number): Set<number> {
  const result = new Set<number>();
  for (const block of blocks) {
    const last = Math.min(block.end, lineCount);
    for (let row = block.start; row <= last; row += 1) result.add(row);
  }
  return result;
}

function collectFences(lines: LineInfo[]) {
  return collectFenceBlocks(lines).map((block) => [block.from, block.to] as [number, number]);
}

/** 代码围栏内容（按起始行号索引），供所见即所得复制按钮使用。 */
function collectCodeFences(lines: LineInfo[]) {
  const blocks = new Map<number, { code: string; endLine: number }>();
  for (const block of collectFenceBlocks(lines)) {
    const openLine = lines[block.start - 1];
    const indent = /^\s*/.exec(openLine.text)?.[0].length ?? 0;
    const contentEnd = block.closed ? block.end - 1 : block.end - 1;
    const content = lines.slice(block.start, contentEnd).map((line) => {
      let removed = 0;
      while (removed < indent && line.text[removed] === ' ') removed += 1;
      return line.text.slice(removed);
    });
    // endLine 为结束围栏的 1-based 行号；未闭合围栏为 0。
    blocks.set(block.start, {
      code: content.join('\n'),
      endLine: block.closed ? block.end : 0,
    });
  }
  return blocks;
}

function collectEmbedBlocks(lines: LineInfo[]) {
  const blocks: Array<{ start: number; end: number; from: number; to: number; source: string }> = [];
  const fenced = fenceLineNumbers(collectFenceBlocks(lines), lines.length);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (fenced.has(index + 1)) continue;
    const opening = /^\s*<(iframe|video|audio)\b/i.exec(line.text);
    if (!opening) continue;
    const tag = opening[1].toLowerCase();
    const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
    let end = index;
    let closeMatch = closeRe.exec(line.text);
    while (!closeMatch && end < lines.length - 1) {
      end += 1;
      if (fenced.has(end + 1)) {
        end = -1;
        break;
      }
      closeMatch = closeRe.exec(lines[end].text);
    }
    if (!closeMatch || end < 0) continue;
    const trailing = lines[end].text.slice((closeMatch.index ?? 0) + closeMatch[0].length).trim();
    if (trailing) continue;
    const source = lines
      .slice(index, end + 1)
      .map((entry) => entry.text)
      .join('\n')
      .trim();
    blocks.push({ start: index + 1, end: end + 1, from: line.from, to: lines[end].to, source });
    index = end;
  }
  return blocks;
}

function collectMindmaps(lines: LineInfo[]) {
  const blocks: Array<{ start: number; end: number; from: number; to: number; source: string }> = [];
  for (const block of collectFenceBlocks(lines)) {
    if (!block.closed) continue;
    const language = block.open.info.split(/\s+/, 1)[0]?.toLowerCase() ?? '';
    if (language !== 'mindmap' && language !== 'svg') continue;
    const source = lines
      .slice(block.start, block.end - 1)
      .map((line) => line.text)
      .join('\n');
    if (language === 'svg' && !/data-mindmap="/i.test(source)) continue;
    blocks.push({ start: block.start, end: block.end, from: block.from, to: block.to, source });
  }
  return blocks;
}

function collectTaggedFences(
  lines: LineInfo[],
  languages: Set<string>,
): Array<{ start: number; end: number; from: number; to: number; source: string }> {
  const blocks: Array<{ start: number; end: number; from: number; to: number; source: string }> = [];
  for (const block of collectFenceBlocks(lines)) {
    if (!block.closed) continue;
    const language = block.open.info.split(/\s+/, 1)[0]?.toLowerCase() ?? '';
    if (!languages.has(language)) continue;
    const source = lines
      .slice(block.start, block.end - 1)
      .map((line) => line.text)
      .join('\n');
    blocks.push({
      start: block.start,
      end: block.end,
      from: block.from,
      to: block.to,
      source,
    });
  }
  return blocks;
}

function collectMathFences(lines: LineInfo[]): MathBlock[] {
  return collectTaggedFences(lines, MATH_FENCE_LANGUAGES).map((block) => ({
    start: block.start,
    end: block.end,
    from: block.from,
    to: block.to,
    tex: block.source,
  }));
}

function collectMermaidFences(lines: LineInfo[]) {
  return collectTaggedFences(lines, MERMAID_FENCE_LANGUAGES);
}

function collectMathBlocks(lines: LineInfo[]): MathBlock[] {
  const blocks: MathBlock[] = [];
  const fenced = fenceLineNumbers(collectFenceBlocks(lines), lines.length);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (fenced.has(index + 1)) continue;
    if (line.text.trim() !== '$$') continue;
    let end = index + 1;
    while (end < lines.length && lines[end].text.trim() !== '$$' && !fenced.has(end + 1)) end += 1;
    if (end >= lines.length || lines[end].text.trim() !== '$$') continue;
    const parts: string[] = [];
    for (let row = index + 1; row < end; row += 1) parts.push(lines[row].text);
    blocks.push({
      start: index + 1,
      end: end + 1,
      from: line.from,
      to: lines[end].to,
      tex: parts.join('\n'),
    });
    index = end;
  }
  return blocks;
}

function isMultiLineSafe(inner: string) {
  if (!inner.includes('\n')) return false;
  if (/\n\s*\n/.test(inner)) return false;
  return inner
    .split('\n')
    .slice(1)
    .every(
      (line) =>
        line.trim() !== '' &&
        !/^\s*(#{1,6}\s|>|[-*+]\s|\d+\.\s|\||```|~~~|\$\$)/.test(line),
    );
}

function buildDecorations(view: EditorView, handlers: LivePreviewHandlers): DecorationSet {
  const entries: Entry[] = [];
  const doc = view.state.doc;
  const ranges = view.state.selection.ranges;
  /** 光标是否落在某个语法片段里；在片段内显示原始标记便于编辑，否则就地渲染。 */
  const cursorIn = (from: number, to: number) =>
    ranges.some((range) => range.from <= to && range.to >= from);
  /** 光标真正落在标记字符之间；停在标记末尾不算，便于列表符号立即渲染。 */
  const cursorInside = (from: number, to: number) =>
    ranges.some((range) => range.from < to && range.to > from);

  const addReplace = (from: number, to: number) => {
    if (to > from) entries.push({ from, to, decoration: Decoration.replace({}) });
  };
  const addMark = (from: number, to: number, cls: string) => {
    if (to > from) entries.push({ from, to, decoration: Decoration.mark({ class: cls }) });
  };
  const addLine = (pos: number, cls: string) => {
    entries.push({ from: pos, to: pos, decoration: Decoration.line({ class: cls }) });
  };
  const overlaps = (target: Array<[number, number]>, from: number, to: number) =>
    target.some(([start, end]) => from < end && to > start);

  // 全文只向 doc 取一次行位置，后续所有扫描都复用这份快照，避免每轮重建时反复查找行。
  const lineInfos: LineInfo[] = [];
  for (let index = 1; index <= doc.lines; index += 1) {
    const line = doc.line(index);
    lineInfos.push({ text: line.text, from: line.from, to: line.to });
  }
  const lines = lineInfos.map((line) => line.text);

  // 引用式链接定义：[id]: url "title"
  const refs = new Map<string, RefDef>();
  const refDefLines = new Set<number>();
  const footnoteDefs = new Map<string, string>();
  const footnoteDefLines = new Set<number>();
  lines.forEach((text, zeroIndex) => {
    const footnote = text.match(/^\s{0,3}\[\^([^\]]+)\]:\s*(.*)$/);
    if (footnote) {
      footnoteDefs.set(footnote[1], footnote[2]);
      footnoteDefLines.add(zeroIndex + 1);
      return;
    }
    const ref = text.match(/^\s{0,3}\[(?!\^)([^\]]+)\]:\s*(\S+)(?:\s+"([^"]*)")?\s*$/);
    if (ref) {
      refs.set(ref[1].trim().toLowerCase(), { url: ref[2], title: ref[3] });
      refDefLines.add(zeroIndex + 1);
    }
  });

  // Setext 标题：下一行是 === / --- 时，当前行按一级/二级标题渲染。
  const setextHeading = new Map<number, 1 | 2>();
  const setextUnderline = new Set<number>();
  for (let index = 0; index < lines.length - 1; index += 1) {
    const next = lines[index + 1];
    const current = lines[index];
    const mark = next.match(/^\s{0,3}(=+|-+)\s*$/);
    if (!mark || !current.trim()) continue;
    if (/^\s*(#{1,6}\s|>|[-*+]\s|\d+\.\s|\||```|~~~|\$\$)/.test(current)) continue;
    setextHeading.set(index + 1, mark[1].startsWith('=') ? 1 : 2);
    setextUnderline.add(index + 2);
  }

  const fences = collectFences(lineInfos);
  const codeFences = collectCodeFences(lineInfos);
  const fenceBlocks = collectFenceBlocks(lineInfos);
  const fenceByStart = new Map(fenceBlocks.map((block) => [block.start, block]));
  const fenceByClose = new Map(
    fenceBlocks.filter((block) => block.closed).map((block) => [block.end, block]),
  );
  const tables = collectTableBlocks(lineInfos);
  const mathBlocks = [...collectMathBlocks(lineInfos), ...collectMathFences(lineInfos)];
  const mindmaps = collectMindmaps(lineInfos);
  const mermaids = collectMermaidFences(lineInfos);
  const embeds = collectEmbedBlocks(lineInfos);
  const callouts = collectCallouts(lineInfos);
  const tableByStart = new Map(tables.map((block) => [block.start, block]));
  const mathByStart = new Map(mathBlocks.map((block) => [block.start, block]));
  const mindmapByStart = new Map(mindmaps.map((block) => [block.start, block]));
  const mermaidByStart = new Map(mermaids.map((block) => [block.start, block]));
  const embedByStart = new Map(embeds.map((block) => [block.start, block]));

  // 跨行强调：只在没有空行、且续行不是新块时生效。
  const multiClaims: Array<[number, number]> = [];
  const fullText = doc.toString();

  // 双链：[[目标]] / [[目标|显示]]；光标进入片段时显示源码便于编辑。
  const wikiRanges: Array<[number, number]> = [];
  const wikiRegex = /\[\[([^[\]\n]{1,300})\]\]/g;
  let wikiMatch: RegExpExecArray | null;
  while (fullText.includes('[[') && (wikiMatch = wikiRegex.exec(fullText))) {
    const start = wikiMatch.index;
    const end = start + wikiMatch[0].length;
    if (fences.some(([from, to]) => start >= from && start < to)) continue;
    if (tables.some((table) => start >= table.from && start < table.to)) continue;
    const lineStart = fullText.lastIndexOf('\n', start) + 1;
    const before = fullText.slice(lineStart, start);
    if ((before.match(/`/g) ?? []).length % 2 === 1) continue;
    const parsed = parseWikiLink(wikiMatch[1]);
    if (!parsed) continue;
    wikiRanges.push([start, end]);
    if (!cursorIn(start, end)) {
      entries.push({
        from: start,
        to: end,
        decoration: Decoration.replace({
          widget: new WikiLinkWidget(parsed.target, parsed.label, handlers.onWikiLink ?? (() => {})),
        }),
      });
    }
  }

  // 不使用 lookbehind（Safari 16.0–16.3 解析即报错）；前置字符不满足时手动回退到下一个起始位置。
  const multiSpecs: Array<{
    regex: RegExp;
    mark: string;
    marker: number;
    need: string;
    excludeBefore?: string;
  }> = [
    { regex: /\*\*([^*]+?)\*\*/gs, mark: 'cm-lp-strong', marker: 2, need: '*' },
    { regex: /~~([^~]+?)~~/gs, mark: 'cm-lp-strike', marker: 2, need: '~' },
    { regex: /\*([^*]+?)\*(?!\*)/gs, mark: 'cm-lp-em', marker: 1, need: '*', excludeBefore: '*' },
    { regex: /_([^_]+?)_(?!_)/gs, mark: 'cm-lp-em', marker: 1, need: '_', excludeBefore: '_' },
  ];
  for (const spec of multiSpecs) {
    if (!fullText.includes(spec.need)) continue;
    spec.regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = spec.regex.exec(fullText))) {
      const start = match.index;
      if (spec.excludeBefore && start > 0 && fullText[start - 1] === spec.excludeBefore) {
        spec.regex.lastIndex = start + 1;
        continue;
      }
      const end = start + match[0].length;
      if (!isMultiLineSafe(match[1])) continue;
      if (fences.some(([from, to]) => start >= from && start < to)) continue;
      if (wikiRanges.some(([from, to]) => start < to && end > from)) continue;
      if (tables.some((table) => start >= table.from && start < table.to)) continue;
      // 跳过列表项开头的 *（它是无序列表标记，不是斜体起始符）。
      const lineStart = fullText.lastIndexOf('\n', start) + 1;
      const before = fullText.slice(lineStart, start);
      if (before.trim() === '' && /^[*-]\s/.test(fullText.slice(start, start + 2))) continue;
      addReplace(start, start + spec.marker);
      addReplace(end - spec.marker, end);
      addMark(start + spec.marker, end - spec.marker, spec.mark);
      multiClaims.push([start, end]);
    }
  }

  let activeFenceEnd = 0;
  let codeCopyPending = false;
  for (let index = 1; index <= lineInfos.length; index += 1) {
    const line = lineInfos[index - 1];
    const text = line.text;

    // iframe / video / audio 嵌入块：光标不在块内时整块渲染成可交互媒体。
    const embedBlock = embedByStart.get(index);
    if (embedBlock && !cursorIn(embedBlock.from, embedBlock.to)) {
      entries.push({
        from: embedBlock.from,
        to: embedBlock.from,
        decoration: Decoration.widget({ widget: new EmbedWidget(embedBlock.source), side: -1 }),
      });
      for (let row = embedBlock.start; row <= embedBlock.end; row += 1) {
        const sourceLine = lineInfos[row - 1];
        addReplace(sourceLine.from, sourceLine.to);
        if (row > embedBlock.start) addLine(sourceLine.from, 'cm-lp-embed-hidden');
      }
      index = embedBlock.end;
      continue;
    }

    // mindmap 围栏：光标不在块内时整块渲染成 simple-mind-map。
    const mindmap = mindmapByStart.get(index);
    if (mindmap && !cursorIn(mindmap.from, mindmap.to)) {
      entries.push({
        from: mindmap.from,
        to: mindmap.from,
        decoration: Decoration.widget({
          widget: new MindmapWidget(mindmap.source, handlers.onEditMindmap),
          side: -1,
        }),
      });
      for (let row = mindmap.start; row <= mindmap.end; row += 1) {
        const sourceLine = lineInfos[row - 1];
        addReplace(sourceLine.from, sourceLine.to);
        if (row > mindmap.start) addLine(sourceLine.from, 'cm-lp-mindmap-hidden');
      }
      index = mindmap.end;
      continue;
    }

    // Mermaid 围栏：光标不在块内时整块渲染。
    const mermaidBlock = mermaidByStart.get(index);
    if (mermaidBlock && !cursorIn(mermaidBlock.from, mermaidBlock.to)) {
      entries.push({
        from: mermaidBlock.from,
        to: mermaidBlock.from,
        decoration: Decoration.widget({ widget: new MermaidWidget(mermaidBlock.source), side: -1 }),
      });
      for (let row = mermaidBlock.start; row <= mermaidBlock.end; row += 1) {
        const sourceLine = lineInfos[row - 1];
        addReplace(sourceLine.from, sourceLine.to);
        if (row > mermaidBlock.start) addLine(sourceLine.from, 'cm-lp-mermaid-hidden');
      }
      index = mermaidBlock.end;
      continue;
    }

    // 多行块级公式（$$ 或 ```math）
    const mathBlock = mathByStart.get(index);
    if (mathBlock && !cursorIn(mathBlock.from, mathBlock.to)) {
      entries.push({
        from: mathBlock.from,
        to: mathBlock.from,
        decoration: Decoration.widget({
          widget: new MathWidget(mathBlock.tex, true),
          side: -1,
        }),
      });
      for (let row = mathBlock.start; row <= mathBlock.end; row += 1) {
        const sourceLine = lineInfos[row - 1];
        addReplace(sourceLine.from, sourceLine.to);
        if (row > mathBlock.start) addLine(sourceLine.from, 'cm-lp-math-hidden');
      }
      index = mathBlock.end;
      continue;
    }

    // 代码围栏：光标不在围栏行时才隐藏；光标在行内要保留字号和行高，否则光标会「消失」。
    const openingFence = fenceByStart.get(index);
    const closingFence = fenceByClose.get(index);
    if (openingFence || closingFence) {
      if (!cursorIn(line.from, line.to)) {
        addLine(line.from, 'cm-lp-fence');
        addReplace(line.from, line.to);
        if (openingFence) {
          const fenceBlock = codeFences.get(index);
          const closeLine = fenceBlock?.endLine ? lineInfos[fenceBlock.endLine - 1] : null;
          if (fenceBlock && (!closeLine || !cursorIn(closeLine.from, closeLine.to))) {
            entries.push({
              from: line.to,
              to: line.to,
              decoration: Decoration.widget({
                widget: new CodeCopyWidget(fenceBlock.code),
                side: 1,
              }),
            });
            codeCopyPending = true;
          } else {
            codeCopyPending = false;
          }
        }
      } else {
        codeCopyPending = false;
      }
      activeFenceEnd = openingFence ? (openingFence.closed ? openingFence.end : lineInfos.length + 1) : 0;
      continue;
    }
    if (activeFenceEnd > 0) {
      addLine(line.from, codeCopyPending ? 'cm-lp-codeblock cm-lp-codeblock-first' : 'cm-lp-codeblock');
      codeCopyPending = false;
      continue;
    }

    // 引用式链接定义行：收起为不可见定义。
    if (refDefLines.has(index)) {
      addLine(line.from, 'cm-lp-refdef');
      if (!cursorIn(line.from, line.to)) addReplace(line.from, line.to);
      continue;
    }

    // 脚注定义行
    if (footnoteDefLines.has(index)) {
      addLine(line.from, 'cm-lp-footnote-def');
      const marker = text.match(/^(\s{0,3})\[\^([^\]]+)\]:\s*/);
      if (marker) {
        const from = line.from + marker[1].length;
        const to = from + marker[0].length - marker[1].length;
        if (!cursorIn(from, to)) {
          entries.push({
            from,
            to,
            decoration: Decoration.replace({
              widget: new TextWidget(`${marker[2]}. `, 'cm-lp-footnote-mark'),
            }),
          });
        }
      }
      continue;
    }

    // Setext 下划线
    if (setextUnderline.has(index)) {
      addLine(line.from, 'cm-lp-setext');
      if (!cursorIn(line.from, line.to)) addReplace(line.from, line.to);
      continue;
    }

    if (setextHeading.has(index)) {
      addLine(line.from, `cm-lp-h${setextHeading.get(index)}`);
    }

    // 表格由 codemirror-markdown-tables 渲染，这里整块跳过，避免行内装饰叠加到表格源码上。
    const table = tableByStart.get(index);
    if (table) {
      index = table.end;
      continue;
    }

    // 分隔线
    const hr = text.match(/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/);
    if (hr) {
      addLine(line.from, 'cm-lp-hr');
      if (!cursorIn(line.from, line.to)) addReplace(line.from, line.to);
      continue;
    }

    const heading = text.match(/^(#{1,6})\s+/);
    if (heading) {
      addLine(line.from, `cm-lp-h${heading[1].length}`);
      if (!cursorIn(line.from, line.from + heading[0].length)) {
        addReplace(line.from, line.from + heading[0].length);
      }
    }

    const callout = callouts.get(index);
    if (callout) {
      const classes = ['cm-lp-callout', `cm-lp-callout-${callout.type}`];
      if (callout.start === index) classes.push('cm-lp-callout-first');
      if (callout.end === index) classes.push('cm-lp-callout-last');
      addLine(line.from, classes.join(' '));

      const hideQuotePrefix = () => {
        const quote = text.match(/^[ \t]{0,3}>\s?/);
        if (quote && !cursorIn(line.from, line.from + quote[0].length)) {
          addReplace(line.from, line.from + quote[0].length);
        }
      };

      if (callout.start === index && !cursorIn(line.from, line.to)) {
        const header = parseCalloutHeader(text);
        if (header?.title) {
          const prefixEnd = line.from + header.prefixLength;
          entries.push({
            from: line.from,
            to: prefixEnd,
            decoration: Decoration.replace({
              widget: new CalloutBadgeWidget(callout.type, ''),
            }),
          });
          addMark(prefixEnd, line.to, 'cm-lp-callout-title');
        } else if (header) {
          entries.push({
            from: line.from,
            to: line.to,
            decoration: Decoration.replace({
              widget: new CalloutBadgeWidget(callout.type, CALLOUT_META[callout.type].label),
            }),
          });
          continue;
        } else {
          hideQuotePrefix();
        }
      } else {
        hideQuotePrefix();
      }
    } else {
      const quote = text.match(/^>\s?/);
      if (quote) {
        addLine(line.from, 'cm-lp-quote');
        if (!cursorIn(line.from, line.from + quote[0].length)) {
          addReplace(line.from, line.from + quote[0].length);
        }
      }
    }

    const task = text.match(/^(\s*)([-*+]|\d+\.)\s+\[([ xX])\]\s+/);
    const list = task ?? text.match(/^(\s*)([-*+]|\d+\.)\s+/);
    if (list) {
      addLine(line.from, 'cm-lp-list');
      const markerStart = line.from + list[1].length;
      const markerEnd = line.from + list[0].length;
      if (task) {
        const checkFrom = markerStart + task[2].length + 1;
        if (!cursorInside(markerStart, markerEnd)) {
          entries.push({
            from: markerStart,
            to: markerEnd,
            decoration: Decoration.replace({
              widget: new TaskWidget(task[3].toLowerCase() === 'x', checkFrom, markerStart, view),
            }),
          });
        }
      } else if (/^[-*+]$/.test(list[2]) && !cursorInside(markerStart, markerEnd)) {
        entries.push({
          from: markerStart,
          to: markerEnd,
          decoration: Decoration.replace({ widget: new TextWidget('• ', 'cm-lp-bullet') }),
        });
      } else if (/^\d+\.$/.test(list[2]) && !cursorInside(markerStart, markerEnd)) {
        entries.push({
          from: markerStart,
          to: markerEnd,
          decoration: Decoration.mark({ class: 'cm-lp-bullet cm-lp-number' }),
        });
      }
    }

    // 独占一行的 $$...$$
    const lineMath = text.includes('$$') ? text.match(/^\s*\$\$([\s\S]+?)\$\$\s*$/) : null;
    if (lineMath) {
      if (!cursorIn(line.from, line.to)) {
        entries.push({
          from: line.from,
          to: line.to,
          decoration: Decoration.replace({
            widget: new MathWidget(lineMath[1].trim(), true),
            block: true,
          }),
        });
        continue;
      }
    }

    const claimedInline: Array<[number, number]> = [];
    const claim = (from: number, to: number) => claimedInline.push([from, to]);
    let match: RegExpExecArray | null;

    // 图片（行内与引用式）
    if (text.includes('![')) {
    const imageInline = /!\[((?:\\.|[^\]\\])*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g;
    while ((match = imageInline.exec(text))) {
      const from = line.from + match.index;
      const to = from + match[0].length;
      claim(from, to);
      if (cursorIn(from, to)) continue;
      const parsed = parseImageSrc(match[2]);
      const assetId = assetIdForUrl(parsed.src);
      entries.push({
        from,
        to,
        decoration: Decoration.replace({
          widget: new ImageWidget(
            parsed.src,
            match[1],
            assetId,
            handlers.getNoteId,
            handlers.onFullscreen,
            handlers.onDelete,
            parsed.width,
            from,
            to,
            Boolean(handlers.canDelete),
            handlers.onResize,
          ),
        }),
      });
    }
    const imageRef = /!\[([^\]]*)\]\[([^\]]*)\]/g;
    while ((match = imageRef.exec(text))) {
      const key = (match[2] || match[1]).trim().toLowerCase();
      const ref = refs.get(key);
      if (!ref) continue;
      const from = line.from + match.index;
      const to = from + match[0].length;
      claim(from, to);
      if (cursorIn(from, to)) continue;
      const parsedRef = parseImageSrc(ref.url);
      entries.push({
        from,
        to,
        decoration: Decoration.replace({
          widget: new ImageWidget(
            parsedRef.src,
            match[1],
            assetIdForUrl(parsedRef.src),
            handlers.getNoteId,
            handlers.onFullscreen,
            handlers.onDelete,
            parsedRef.width,
            from,
            to,
            Boolean(handlers.canDelete),
          ),
        }),
      });
    }
    }

    // 脚注引用
    if (text.includes('[^')) {
    const footnoteRef = /\[\^([^\]\n]+)\]/g;
    while ((match = footnoteRef.exec(text))) {
      if (match.index > 0 && text[match.index - 1] === '\\') {
        footnoteRef.lastIndex = match.index + 1;
        continue;
      }
      const from = line.from + match.index;
      const to = from + match[0].length;
      if (overlaps(claimedInline, from, to) || cursorIn(from, to)) continue;
      claim(from, to);
      entries.push({
        from,
        to,
        decoration: Decoration.replace({
          widget: new FootnoteRefWidget(match[1], footnoteDefs.get(match[1]) ?? ''),
        }),
      });
    }
    }

    // 行内链接
    if (text.includes('](')) {
    const linkInline = /\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g;
    while ((match = linkInline.exec(text))) {
      const start = line.from + match.index;
      const end = start + match[0].length;
      if (overlaps(claimedInline, start, end) || cursorIn(start, end)) continue;
      claim(start, end);
      const labelStart = start + 1;
      const labelEnd = labelStart + match[1].length;
      addReplace(start, labelStart);
      addReplace(labelEnd, end);
      addMark(labelStart, labelEnd, 'cm-lp-link');
    }
    }

    // 引用式链接：[text][id] / [text][]
    if (text.includes('][')) {
    const linkRef = /\[([^\]\n]+)\]\[([^\]\n]*)\]/g;
    while ((match = linkRef.exec(text))) {
      const key = (match[2] || match[1]).trim().toLowerCase();
      if (!refs.has(key)) continue;
      const start = line.from + match.index;
      const end = start + match[0].length;
      if (overlaps(claimedInline, start, end) || cursorIn(start, end)) continue;
      claim(start, end);
      const labelStart = start + 1;
      const labelEnd = labelStart + match[1].length;
      addReplace(start, labelStart);
      addReplace(labelEnd, end);
      addMark(labelStart, labelEnd, 'cm-lp-link');
    }
    }

    // 快捷键引用：[id]
    if (refs.size > 0 && text.includes('[')) {
    const shortcutRef = /\[(?!\^)([^\]\n]+)\]/g;
    while ((match = shortcutRef.exec(text))) {
      const key = match[1].trim().toLowerCase();
      if (!refs.has(key)) continue;
      const start = line.from + match.index;
      const end = start + match[0].length;
      if (overlaps(claimedInline, start, end) || cursorIn(start, end)) continue;
      claim(start, end);
      addReplace(start, start + 1);
      addReplace(end - 1, end);
      addMark(start + 1, end - 1, 'cm-lp-link');
    }
    }

    // 行内公式
    if (text.includes('$')) {
    const inlineMath = /\$(?!\s)([^$\n]*?[^\s$])\$(?!\$)/g;
    while ((match = inlineMath.exec(text))) {
      if (match.index > 0 && text[match.index - 1] === '\\') {
        inlineMath.lastIndex = match.index + 1;
        continue;
      }
      const start = line.from + match.index;
      const end = start + match[0].length;
      if (overlaps(claimedInline, start, end) || cursorIn(start, end)) continue;
      claim(start, end);
      if (/^\$/.test(text.slice(match.index + 1))) continue;
      entries.push({
        from: start,
        to: end,
        decoration: Decoration.replace({ widget: new MathWidget(match[1], false) }),
      });
    }
    }

    // 内联 HTML
    if (text.includes('<')) {
    const htmlPattern = /(?:<([a-z][a-z0-9-]*)(?:\s[^<>]*)?>[\s\S]*?<\/\1>|<br\s*\/?>)/gi;
    while ((match = htmlPattern.exec(text))) {
      const start = line.from + match.index;
      const end = start + match[0].length;
      if (overlaps(claimedInline, start, end) || cursorIn(start, end)) continue;
      const safe = sanitizeInlineHtml(match[0]);
      if (!safe.trim()) continue;
      claim(start, end);
      entries.push({
        from: start,
        to: end,
        decoration: Decoration.replace({ widget: new HtmlWidget(match[0]) }),
      });
    }
    }

    // 单行强调
    if (/[*~_`=]/.test(text)) {
    // 彩色文字高亮：=={color}文字==；先于普通 ==文字== 处理并占用范围，避免被按默认黄色解析。
    const coloredHighlight = new RegExp(
      `==(?!=)\\{(${MARK_COLOR_PATTERN})\\}((?:\\\\.|[^=\\n])+?)==(?!==)`,
      'g',
    );
    while ((match = coloredHighlight.exec(text))) {
      const start = line.from + match.index;
      const end = start + match[0].length;
      if (
        overlaps(claimedInline, start, end) ||
        overlaps(multiClaims, start, end) ||
        cursorIn(start, end)
      ) {
        continue;
      }
      const color = match[1];
      const openEnd = start + color.length + 4;
      const contentEnd = end - 2;
      if (contentEnd <= openEnd) continue;
      addReplace(start, openEnd);
      addReplace(contentEnd, end);
      addMark(
        openEnd,
        contentEnd,
        color === 'yellow' ? 'cm-lp-mark' : `cm-lp-mark cm-lp-mark-${color}`,
      );
      claim(start, end);
    }
    const patterns: Array<{ regex: RegExp; mark: string; excludeBefore?: string }> = [
      { regex: /\*\*\*([^*\n]+)\*\*\*/g, mark: 'cm-lp-strong cm-lp-em' },
      { regex: /\*\*([^*\n]+)\*\*/g, mark: 'cm-lp-strong' },
      { regex: /~~([^~\n]+)~~/g, mark: 'cm-lp-strike' },
      { regex: /==(?!=)([^=\n]+?)==(?!==)/g, mark: 'cm-lp-mark' },
      { regex: /\*([^*\n]+)\*(?!\*)/g, mark: 'cm-lp-em', excludeBefore: '*' },
      { regex: /_([^_\n]+)_(?!_)/g, mark: 'cm-lp-em', excludeBefore: '_' },
      { regex: /`([^`\n]+)`/g, mark: 'cm-lp-code' },
    ];
    for (const pattern of patterns) {
      pattern.regex.lastIndex = 0;
      while ((match = pattern.regex.exec(text))) {
        const localStart = match.index;
        if (
          pattern.excludeBefore &&
          localStart > 0 &&
          text[localStart - 1] === pattern.excludeBefore
        ) {
          pattern.regex.lastIndex = localStart + 1;
          continue;
        }
        const start = line.from + localStart;
        const end = start + match[0].length;
        if (
          overlaps(claimedInline, start, end) ||
          overlaps(multiClaims, start, end) ||
          cursorIn(start, end)
        ) {
          continue;
        }
        const side = (match[0].length - match[1].length) / 2;
        addReplace(start, start + side);
        addReplace(end - side, end);
        addMark(start + side, end - side, pattern.mark);
        claim(start, end);
      }
    }
    }

    // Emoji 短码：:smile: → 😄；光标进入短码内时显示源码便于编辑。
    if (text.includes(':')) {
      const protectedSpans: Array<[number, number]> = [];
      const protect = (regex: RegExp, excludeBefore?: string) => {
        regex.lastIndex = 0;
        let protectedMatch: RegExpExecArray | null;
        while ((protectedMatch = regex.exec(text))) {
          if (
            excludeBefore &&
            protectedMatch.index > 0 &&
            text[protectedMatch.index - 1] === excludeBefore
          ) {
            regex.lastIndex = protectedMatch.index + 1;
            continue;
          }
          const from = line.from + protectedMatch.index;
          protectedSpans.push([from, from + protectedMatch[0].length]);
        }
      };
      protect(/`[^`\n]+`/g);
      protect(/\$(?!\s)[^$\n]*?[^\s$]\$(?!\d)/g, '\\');
      protect(/<[^<>\n]+>/g);
      protect(/https?:\/\/[^\s<>()]+/g);
      protect(/\]\([^)\n]*\)/g);
      for (const shortcode of findEmojiShortcodes(text)) {
        const start = line.from + shortcode.start;
        const end = line.from + shortcode.end;
        if (
          cursorIn(start, end) ||
          overlaps(claimedInline, start, end) ||
          overlaps(multiClaims, start, end) ||
          overlaps(protectedSpans, start, end)
        ) {
          continue;
        }
        entries.push({
          from: start,
          to: end,
          decoration: Decoration.replace({
            widget: new TextWidget(shortcode.emoji, 'cm-lp-emoji'),
          }),
        });
        claim(start, end);
      }
    }
  }

  entries.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder<Decoration>();
  let lastFrom = -1;
  let lastTo = -1;
  for (const entry of entries) {
    if (entry.from === lastFrom && entry.to === lastTo) continue;
    if (entry.from < lastFrom || (entry.from === lastFrom && entry.to < lastTo)) continue;
    builder.add(entry.from, entry.to, entry.decoration);
    lastFrom = entry.from;
    lastTo = entry.to;
  }
  return builder.finish();
}

/** 输入/选区变化后延迟重算全文装饰的防抖时间；期间先用映射后的轻量装饰。 */
export const LIVE_PREVIEW_REBUILD_DELAY_MS = 150;

/**
 * 轻量路径：把旧装饰映射到新文档，并丢弃与本次改动相交的语法装饰。
 *
 * 正在编辑的片段先显示源码，避免映射后的替换装饰把新输入字符遮住；未受影响的
 * 区域继续复用旧装饰，等防抖结束后再由 buildDecorations 全量校正。
 */
export function mapLivePreviewDecorations(
  decorations: DecorationSet,
  changes: ChangeSet,
): DecorationSet {
  if (changes.empty || decorations === Decoration.none) return decorations;
  const changed: Array<[number, number]> = [];
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    changed.push([fromB, toB]);
  });
  if (changed.length === 0) return decorations;

  const mapped = decorations.map(changes);
  let filterFrom = Infinity;
  let filterTo = -Infinity;
  for (const [from, to] of changed) {
    if (from < filterFrom) filterFrom = from;
    if (to > filterTo) filterTo = to;
  }
  return mapped.update({
    filterFrom,
    filterTo,
    filter: (from, to) => {
      if (from === to) {
        // 行装饰与零长度 widget：位置落在改动范围内才清理。
        return !changed.some(([start, end]) => from >= start && from <= end);
      }
      return !changed.some(([start, end]) => from < end && to > start);
    },
  });
}

/** 所见即所得：在 CodeMirror 上隐藏 Markdown 标记、就地渲染块级与行内语法。 */
export function livePreview(handlers: LivePreviewHandlers) {
  class Plugin {
    decorations: DecorationSet;
    private rebuildTimer: number | null = null;
    private destroyed = false;

    constructor(private readonly view: EditorView) {
      this.decorations = buildDecorations(view, handlers);
    }

    private scheduleRebuild() {
      if (this.rebuildTimer !== null) window.clearTimeout(this.rebuildTimer);
      this.rebuildTimer = window.setTimeout(() => {
        this.rebuildTimer = null;
        if (this.destroyed) return;
        this.decorations = buildDecorations(this.view, handlers);
        // 装饰是在 update 之外异步更新的，发一个空事务让 CodeMirror 重新读取插件装饰并重绘。
        this.view.dispatch({});
      }, LIVE_PREVIEW_REBUILD_DELAY_MS);
    }

    update(update: ViewUpdate) {
      // 滚动不重建装饰，避免图片组件反复卸载重挂导致闪屏。
      if (update.docChanged) {
        this.decorations = mapLivePreviewDecorations(this.decorations, update.changes);
        this.scheduleRebuild();
      } else if (update.selectionSet) {
        this.scheduleRebuild();
      }
    }

    destroy() {
      this.destroyed = true;
      if (this.rebuildTimer !== null) {
        window.clearTimeout(this.rebuildTimer);
        this.rebuildTimer = null;
      }
    }
  }

  return ViewPlugin.fromClass(Plugin, {
    decorations: (plugin: Plugin) => plugin.decorations,
  });
}
