import DOMPurify from 'dompurify';

/**
 * 思维导图数据直接使用 simple-mind-map 的节点树，序列化后放进 ```mindmap 代码块。
 * 不再兼容旧的缩进大纲格式；解析失败时按无效数据处理。
 */

export interface MindMapNodeData {
  text?: string;
  expand?: boolean;
  richText?: boolean;
  [key: string]: unknown;
}

export interface MindMapNode {
  data: MindMapNodeData;
  children?: MindMapNode[];
}

export interface MindMapDoc {
  version: 1;
  layout: string;
  theme: string;
  root: MindMapNode;
}

export const MINDMAP_LAYOUTS = [
  { value: 'logicalStructure', label: '向右' },
  { value: 'logicalStructureLeft', label: '向左' },
  { value: 'mindMap', label: '双向' },
  { value: 'catalogOrganization', label: '目录' },
  { value: 'organizationStructure', label: '组织结构' },
  { value: 'verticalTimeline', label: '时间轴' },
  { value: 'fishbone', label: '鱼骨' },
] as const;

export const MINDMAP_THEMES = [
  { value: 'default', label: '默认' },
  { value: 'appBlue', label: '苹果蓝' },
  { value: 'appDark', label: '深色' },
  { value: 'paper', label: '纸感' },
] as const;

const LAYOUT_VALUES = new Set<string>(MINDMAP_LAYOUTS.map((item) => item.value));
const THEME_VALUES = new Set<string>(MINDMAP_THEMES.map((item) => item.value));

export function normalizeLayout(value: unknown): string {
  return typeof value === 'string' && LAYOUT_VALUES.has(value) ? value : 'logicalStructure';
}

export function normalizeTheme(value: unknown): string {
  return typeof value === 'string' && THEME_VALUES.has(value) ? value : 'default';
}

export function createDefaultMindMap(rootText: string, branchText: string, childText: string): MindMapDoc {
  return {
    version: 1,
    layout: 'logicalStructure',
    theme: 'default',
    root: {
      data: { text: rootText },
      children: [
        { data: { text: branchText }, children: [{ data: { text: childText } }] },
        { data: { text: branchText }, children: [{ data: { text: childText } }] },
      ],
    },
  };
}

function cleanNode(node: MindMapNode): MindMapNode {
  const data = { ...node.data };
  delete data.isActive;
  delete data.needUpdate;
  delete data.resetRichText;
  delete data.inserting;
  const children = Array.isArray(node.children) ? node.children.map(cleanNode) : undefined;
  return children ? { data, children } : { data };
}

/** 把 simple-mind-map 的 getData(true) 结果收敛成可持久化的文档。 */
export function serializeMindMap(data: {
  layout?: string;
  theme?: { template?: string };
  root: MindMapNode;
}): MindMapDoc {
  return {
    version: 1,
    layout: normalizeLayout(data.layout),
    theme: normalizeTheme(data.theme?.template),
    root: cleanNode(data.root),
  };
}

export function mindmapBlock(doc: MindMapDoc) {
  return ['```mindmap', JSON.stringify(doc, null, 2), '```'].join('\n');
}

/** 去掉交互态元素与样式，避免静态预览出现 hover 框、拖拽高亮或依赖被过滤的 <style>。 */
function cleanSvg(svg: string) {
  try {
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    parsed.querySelectorAll('style, .smm-hover-node').forEach((node) => node.remove());
    parsed.querySelectorAll('.smm-node-dragging, .smm-node-highlight, .active').forEach((node) => {
      node.classList.remove('smm-node-dragging', 'smm-node-highlight', 'active');
    });
    return new XMLSerializer().serializeToString(parsed.documentElement);
  } catch {
    return svg;
  }
}

const THEME_BACKGROUND: Record<string, string> = {
  default: '#fafafa',
  appBlue: '#ffffff',
  appDark: '#1c1c1e',
  paper: '#fbf8f1',
};

/** 把导图渲染成静态 SVG 插入正文；JSON 藏在 data-mindmap 里用于再次编辑。 */
export function mindmapSvgBlock(svg: string, doc: MindMapDoc) {
  const encoded = encodeURIComponent(JSON.stringify(doc));
  if (!/<svg\b/i.test(svg)) return mindmapBlock(doc);
  const background = THEME_BACKGROUND[doc.theme] ?? THEME_BACKGROUND.default;
  const withData = cleanSvg(svg).replace(
    /<svg\b([^>]*)>/i,
    `<svg$1 data-mindmap="${encoded}"><rect x="0" y="0" width="100%" height="100%" fill="${background}"/>`,
  );
  return ['```svg', withData.trim(), '```'].join('\n');
}

export function parseMindMapSource(source: string): MindMapDoc | null {
  const text = source.trim();
  if (text.startsWith('{')) return parseMindMapDoc(text);
  const match = text.match(/data-mindmap="([^"]+)"/i);
  if (!match) return null;
  try {
    return parseMindMapDoc(decodeURIComponent(match[1]));
  } catch {
    return null;
  }
}

export interface MindMapBlock {
  /** 代码块起始偏移（开围栏行首）。 */
  from: number;
  /** 代码块结束偏移（闭围栏行尾，不含换行）。 */
  to: number;
  source: string;
  doc: MindMapDoc | null;
}

/** 扫描正文里的 ```mindmap 代码块，返回可替换的源码区间。 */
export function findMindMapBlocks(content: string): MindMapBlock[] {
  const blocks: MindMapBlock[] = [];
  const lines = content.split('\n');
  let offset = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const open = line.match(/^\s*(```|~~~)\s*(mindmap|svg)\b/i);
    if (!open) {
      offset += line.length + 1;
      continue;
    }
    const from = offset;
    const parts: string[] = [];
    let cursor = offset + line.length + 1;
    let end = index + 1;
    for (; end < lines.length; end += 1) {
      const current = lines[end];
      if (/^\s*(```|~~~)\s*$/.test(current)) break;
      parts.push(current);
      cursor += current.length + 1;
    }
    if (end >= lines.length) {
      offset += line.length + 1;
      continue;
    }
    const to = cursor + lines[end].length;
    const source = parts.join('\n');
    const doc = parseMindMapSource(source);
    if (open[2].toLowerCase() === 'svg' && !doc) {
      offset = to + 1;
      index = end;
      continue;
    }
    blocks.push({ from, to, source, doc });
    offset = to + 1;
    index = end;
  }
  return blocks;
}

export function findMindMapBlockAt(content: string, position: number): MindMapBlock | null {
  return findMindMapBlocks(content).find((block) => position >= block.from && position <= block.to) ?? null;
}

function isNode(value: unknown): value is MindMapNode {
  if (!value || typeof value !== 'object') return false;
  const node = value as { data?: unknown; children?: unknown };
  if (!node.data || typeof node.data !== 'object') return false;
  if (node.children !== undefined && !Array.isArray(node.children)) return false;
  return true;
}

export function parseMindMapDoc(source: string): MindMapDoc | null {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const doc = raw as Partial<MindMapDoc>;
  if (!isNode(doc.root)) return null;
  return {
    version: 1,
    layout: normalizeLayout(doc.layout),
    theme: normalizeTheme(doc.theme),
    root: doc.root,
  };
}

const RICH_TEXT_TAGS = ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'del', 'span'];
const SHAPES = new Set([
  'rectangle',
  'diamond',
  'parallelogram',
  'roundedRectangle',
  'octagonalRectangle',
  'outerTriangularRectangle',
  'innerTriangularRectangle',
  'ellipse',
  'circle',
]);
const COLOR_STYLE_KEYS = new Set(['fillColor', 'color', 'borderColor', 'lineColor', 'startColor', 'endColor']);
const NUMBER_STYLE_KEYS = new Set([
  'fontSize',
  'borderWidth',
  'borderRadius',
  'paddingX',
  'paddingY',
  'lineWidth',
]);
const STYLE_KEYS = new Set([
  ...COLOR_STYLE_KEYS,
  ...NUMBER_STYLE_KEYS,
  'shape',
  'fontFamily',
  'fontWeight',
  'fontStyle',
  'borderDasharray',
  'lineDasharray',
  'lineFlow',
  'textDecoration',
  'textAlign',
  'gradientStyle',
  'startDir',
  'endDir',
  'lineMarkerDir',
  'imgPlacement',
  'tagPlacement',
]);
const ICON_ID = /^(priority|progress|expression|sign)_[\w-]+$/;
const COLOR_VALUE = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\)|transparent|none|[a-z]{3,20})$/i;

function sanitizeText(value: unknown, richText: boolean) {
  const text = typeof value === 'string' ? value : '';
  if (!richText && !/<[a-z!/][^>]*>/i.test(text)) return text;
  return DOMPurify.sanitize(text, { ALLOWED_TAGS: RICH_TEXT_TAGS, ALLOWED_ATTR: [] });
}

function sanitizeColor(value: unknown) {
  return typeof value === 'string' && value.length <= 60 && COLOR_VALUE.test(value) ? value : undefined;
}

function sanitizeArray(value: unknown, max = 2) {
  if (!Array.isArray(value) || value.length > max) return undefined;
  const list = value.filter((item) => typeof item === 'number' && Number.isFinite(item));
  return list.length === value.length ? list : undefined;
}

function sanitizeIcons(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const list = value.filter((item) => typeof item === 'string' && ICON_ID.test(item)).slice(0, 6);
  return list.length ? list : undefined;
}

function sanitizeTags(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const list = value
    .map((item) => {
      const text = typeof item === 'string' ? item : (item as { text?: unknown } | null)?.text;
      return typeof text === 'string' ? text.trim().slice(0, 40) : '';
    })
    .filter(Boolean)
    .slice(0, 5);
  return list.length ? list : undefined;
}

function sanitizeUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2000) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function sanitizeRange(value: unknown) {
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  if (!value.every((item) => Number.isInteger(item) && item >= 0 && item < 10000)) return undefined;
  return [value[0] as number, value[1] as number];
}

function sanitizeStyle(data: MindMapNodeData, key: string, value: unknown) {
  if (key === 'shape') {
    if (typeof value === 'string' && SHAPES.has(value)) data[key] = value;
    return;
  }
  if (NUMBER_STYLE_KEYS.has(key)) {
    const number = Number(value);
    if (Number.isFinite(number) && number >= 0 && number <= 1000) data[key] = number;
    return;
  }
  if (key === 'startDir' || key === 'endDir') {
    const list = sanitizeArray(value, 2);
    if (list) data[key] = list;
    return;
  }
  if (key === 'fontFamily') {
    if (typeof value === 'string' && value.length <= 120 && /^[\w\s,'"-]+$/.test(value)) data[key] = value;
    return;
  }
  if (key === 'fontWeight') {
    if (typeof value === 'string' && /^(normal|bold|bolder|lighter|[1-9]00)$/.test(value)) data[key] = value;
    return;
  }
  if (key === 'fontStyle') {
    if (typeof value === 'string' && /^(normal|italic|oblique)$/.test(value)) data[key] = value;
    return;
  }
  if (key === 'textDecoration') {
    if (typeof value === 'string' && /^(none|(underline|line-through|overline)(\s+(underline|line-through|overline))*)$/.test(value)) {
      data[key] = value;
    }
    return;
  }
  if (key === 'textAlign') {
    if (typeof value === 'string' && /^(left|right|center|justify)$/.test(value)) data[key] = value;
    return;
  }
  if (key === 'lineMarkerDir') {
    if (value === 'start' || value === 'end') data[key] = value;
    return;
  }
  if (key === 'imgPlacement' || key === 'tagPlacement') {
    if (typeof value === 'string' && /^(top|bottom|left|right)$/.test(value)) data[key] = value;
    return;
  }
  if (key === 'borderDasharray' || key === 'lineDasharray') {
    if (typeof value === 'string' && /^(none|[\d.,\s]+)$/.test(value)) data[key] = value;
    return;
  }
  if (key === 'lineFlow' || key === 'gradientStyle') {
    data[key] = value === true;
    return;
  }
  const color = sanitizeColor(value);
  if (color) data[key] = color;
}

function sanitizeGeneralization(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const list = value
    .slice(0, 10)
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const data = sanitizeNodeData(item as MindMapNodeData);
      const range = sanitizeRange((item as { range?: unknown }).range);
      if (range) data.range = range;
      return data;
    })
    .filter((item): item is MindMapNodeData => item !== null);
  return list.length ? list : undefined;
}

function sanitizeNodeData(input: MindMapNodeData): MindMapNodeData {
  const data: MindMapNodeData = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === 'text') {
      data.text = sanitizeText(value, input.richText === true);
    } else if (key === 'richText' || key === 'expand') {
      data[key] = value === true;
    } else if (key === 'icon') {
      const icons = sanitizeIcons(value);
      if (icons) data.icon = icons;
    } else if (key === 'tag') {
      const tags = sanitizeTags(value);
      if (tags) data.tag = tags;
    } else if (key === 'hyperlink') {
      const url = sanitizeUrl(value);
      if (url) data.hyperlink = url;
    } else if (key === 'hyperlinkTitle') {
      if (typeof value === 'string') data.hyperlinkTitle = value.trim().slice(0, 80);
    } else if (key === 'generalization') {
      const list = sanitizeGeneralization(value);
      if (list) data.generalization = list;
    } else if (key === 'range') {
      const range = sanitizeRange(value);
      if (range) data.range = range;
    } else if (STYLE_KEYS.has(key)) {
      sanitizeStyle(data, key, value);
    }
  }
  return data;
}

function sanitizeNode(node: MindMapNode): MindMapNode {
  const children = Array.isArray(node.children) ? node.children.filter(isNode).map(sanitizeNode) : [];
  return { data: sanitizeNodeData(node.data), children };
}

/**
 * 只读渲染前的清洗：保留文字、展开状态、节点样式与安全的结构化数据，
 * 丢弃图片、附件、备注、uid 等会让预览加载外部资源或改写画布的数据。
 */
export function sanitizeMindMapDoc(doc: MindMapDoc): MindMapDoc {
  return { ...doc, theme: normalizeTheme(doc.theme), layout: normalizeLayout(doc.layout), root: sanitizeNode(doc.root) };
}
