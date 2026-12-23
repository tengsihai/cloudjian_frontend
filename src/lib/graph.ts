import type { GraphNote } from './types';
import { buildWikiLinkIndex } from './wikiLinks';
import { storageGet, storageSet } from './storage';

export interface GraphEdge {
  source: string;
  target: string;
  kind: 'link' | 'tag' | 'attachment';
}

export type GraphNodeKind = 'note' | 'tag' | 'attachment';

export interface RenderGraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  note?: GraphNote;
  fileId?: string;
  color: string;
  created_at: number;
  degree: number;
}

export interface GraphColorGroup {
  id: string;
  query: string;
  color: string;
}

export interface GraphSettings {
  search: string;
  showTags: boolean;
  showAttachments: boolean;
  showOrphans: boolean;
  colorGroups: GraphColorGroup[];
  arrows: boolean;
  /** 0–100 */
  textOpacity: number;
  /** 40–250，100 为默认 */
  nodeSize: number;
  /** 30–300，100 为默认 */
  linkThickness: number;
  /** 0–200，100 为默认 */
  centerForce: number;
  /** 0–300，100 为默认 */
  repelForce: number;
  /** 0–300，100 为默认 */
  linkForce: number;
  /** 30–300 px */
  linkDistance: number;
  /** 局部关系图深度 1–6 */
  localDepth: number;
}

export const GRAPH_COLOR_PALETTE = [
  '#0a84ff',
  '#ff9f0a',
  '#30d158',
  '#ff453a',
  '#bf5af2',
  '#64d2ff',
  '#ffd60a',
  '#ff375f',
];

export const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  search: '',
  showTags: false,
  showAttachments: false,
  showOrphans: true,
  colorGroups: [],
  arrows: false,
  textOpacity: 100,
  nodeSize: 100,
  linkThickness: 100,
  centerForce: 100,
  repelForce: 100,
  linkForce: 100,
  linkDistance: 110,
  localDepth: 2,
};

const GRAPH_SETTINGS_KEY = 'cloudjian.graph.settings.v1';

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function normalizeGraphSettings(raw: unknown): GraphSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const groups = Array.isArray(source.colorGroups) ? source.colorGroups : [];
  const colorGroups: GraphColorGroup[] = groups
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
    .map((entry, index) => ({
      id: typeof entry.id === 'string' && entry.id ? entry.id : `group-${index}`,
      query: typeof entry.query === 'string' ? entry.query : '',
      color:
        typeof entry.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(entry.color)
          ? entry.color
          : GRAPH_COLOR_PALETTE[0],
    }));
  return {
    search: typeof source.search === 'string' ? source.search : DEFAULT_GRAPH_SETTINGS.search,
    showTags: typeof source.showTags === 'boolean' ? source.showTags : DEFAULT_GRAPH_SETTINGS.showTags,
    showAttachments:
      typeof source.showAttachments === 'boolean'
        ? source.showAttachments
        : DEFAULT_GRAPH_SETTINGS.showAttachments,
    showOrphans:
      typeof source.showOrphans === 'boolean' ? source.showOrphans : DEFAULT_GRAPH_SETTINGS.showOrphans,
    colorGroups,
    arrows: typeof source.arrows === 'boolean' ? source.arrows : DEFAULT_GRAPH_SETTINGS.arrows,
    textOpacity: clampNumber(source.textOpacity, 0, 100, DEFAULT_GRAPH_SETTINGS.textOpacity),
    nodeSize: clampNumber(source.nodeSize, 40, 250, DEFAULT_GRAPH_SETTINGS.nodeSize),
    linkThickness: clampNumber(source.linkThickness, 30, 300, DEFAULT_GRAPH_SETTINGS.linkThickness),
    centerForce: clampNumber(source.centerForce, 0, 200, DEFAULT_GRAPH_SETTINGS.centerForce),
    repelForce: clampNumber(source.repelForce, 0, 300, DEFAULT_GRAPH_SETTINGS.repelForce),
    linkForce: clampNumber(source.linkForce, 0, 300, DEFAULT_GRAPH_SETTINGS.linkForce),
    linkDistance: clampNumber(source.linkDistance, 30, 300, DEFAULT_GRAPH_SETTINGS.linkDistance),
    localDepth: clampNumber(source.localDepth, 1, 6, DEFAULT_GRAPH_SETTINGS.localDepth),
  };
}

export function loadGraphSettings(): GraphSettings {
  try {
    const raw = storageGet(GRAPH_SETTINGS_KEY);
    return normalizeGraphSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeGraphSettings(null);
  }
}

export function saveGraphSettings(settings: GraphSettings) {
  storageSet(GRAPH_SETTINGS_KEY, JSON.stringify(settings));
}

export function resetGraphSettings(): GraphSettings {
  return normalizeGraphSettings(null);
}

/** 同一笔记本内按标题 / 路径解析双链，生成有向边。 */
export function noteEdges(notes: GraphNote[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const index = buildWikiLinkIndex(notes);
  for (const note of notes) {
    for (const raw of note.links ?? []) {
      const target = index.resolve(raw, note.category_path);
      if (!target || target.note_id === note.note_id) continue;
      const key = `${note.note_id}>${target.note_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ source: note.note_id, target: target.note_id, kind: 'link' });
    }
  }
  return edges;
}

/** 图谱内搜索：空格分隔关键词（AND），支持 `tag:标签` 与 `#标签` 语法。 */
export function matchesGraphQuery(note: GraphNote, query: string): boolean {
  const terms = query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!terms.length) return true;
  const tags = (note.tags ?? []).map((tag) => tag.toLocaleLowerCase());
  const haystack = [note.title, note.slug, note.category_path, ...(note.tags ?? [])]
    .join('\n')
    .toLocaleLowerCase();
  return terms.every((term) => {
    if (term.startsWith('tag:')) {
      const needle = term.slice(4);
      return !!needle && tags.some((tag) => tag.includes(needle));
    }
    if (term.startsWith('#') && term.length > 1) {
      const needle = term.slice(1);
      return tags.some((tag) => tag.includes(needle));
    }
    return haystack.includes(term);
  });
}

export function colorForNote(note: GraphNote, groups: GraphColorGroup[]): string | null {
  for (const group of groups) {
    if (!group.query.trim()) continue;
    if (matchesGraphQuery(note, group.query)) return group.color;
  }
  return null;
}

/** 局部关系图：从根节点出发按无向边做 BFS，最多 depth 层。 */
export function localGraphNoteIds(rootId: string, edges: GraphEdge[], depth: number): Set<string> {
  const adjacency = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (edge.kind !== 'link') continue;
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, new Set());
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, new Set());
    adjacency.get(edge.source)!.add(edge.target);
    adjacency.get(edge.target)!.add(edge.source);
  }
  const visited = new Set<string>([rootId]);
  let frontier = [rootId];
  for (let step = 0; step < Math.max(0, depth); step += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbor of adjacency.get(id) ?? []) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        next.push(neighbor);
      }
    }
    if (!next.length) break;
    frontier = next;
  }
  return visited;
}
