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
  { value: 'organizationStructure', label: '向下' },
] as const;

const LAYOUT_VALUES = new Set<string>(MINDMAP_LAYOUTS.map((item) => item.value));

export function normalizeLayout(value: unknown): string {
  return typeof value === 'string' && LAYOUT_VALUES.has(value) ? value : 'logicalStructure';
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
  const children = Array.isArray(node.children) ? node.children.map(cleanNode) : undefined;
  return children ? { data, children } : { data };
}

/** 把 simple-mind-map 的 getData(true) 结果收敛成可持久化的文档。 */
export function serializeMindMap(data: { layout?: string; root: MindMapNode }): MindMapDoc {
  return {
    version: 1,
    layout: normalizeLayout(data.layout),
    theme: 'default',
    root: cleanNode(data.root),
  };
}

export function mindmapBlock(doc: MindMapDoc) {
  return ['```mindmap', JSON.stringify(doc, null, 2), '```'].join('\n');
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
    theme: 'default',
    root: doc.root,
  };
}

const RICH_TEXT_TAGS = ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'del', 'span'];
const RENDER_NODE_KEYS = ['text', 'richText', 'expand'] as const;

function sanitizeText(value: unknown, richText: boolean) {
  const text = typeof value === 'string' ? value : '';
  if (!richText && !/<[a-z!/][^>]*>/i.test(text)) return text;
  return DOMPurify.sanitize(text, { ALLOWED_TAGS: RICH_TEXT_TAGS, ALLOWED_ATTR: [] });
}

function sanitizeNode(node: MindMapNode): MindMapNode {
  const data: MindMapNodeData = {};
  for (const key of RENDER_NODE_KEYS) {
    if (!(key in node.data)) continue;
    if (key === 'text') {
      data.text = sanitizeText(node.data.text, node.data.richText === true);
    } else {
      data[key] = node.data[key];
    }
  }
  const children = Array.isArray(node.children) ? node.children.filter(isNode).map(sanitizeNode) : [];
  return { data, children };
}

/**
 * 只读渲染前的最小化清洗：节点只保留文字与展开状态。
 * simple-mind-map 会把富文本写进 innerHTML、按节点数据加载图片和图标、响应链接点击，
 * 分享页/预览页不能信任代码块里的任意 JSON，因此图片、图标、备注、链接等一律丢弃。
 */
export function sanitizeMindMapDoc(doc: MindMapDoc): MindMapDoc {
  return { ...doc, root: sanitizeNode(doc.root) };
}
