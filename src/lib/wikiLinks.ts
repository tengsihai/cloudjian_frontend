import type { GraphNote } from './types';

export interface ParsedWikiLink {
  target: string;
  label: string;
}

export interface ResolvedWikiLink {
  target: string;
  label: string;
  note: GraphNote | null;
}

const WIKI_LINK_RE = /\[\[([^[\]\n]{1,300})\]\]/g;

/**
 * 与后端 `common.parse_wiki_links` 同一归一口径：目标先 NFC 归一，再按 Python `str.casefold()` 判重。
 * JS 无内置 casefold，这里逐码点用 `toUpperCase().toLowerCase()` 近似（对 Unicode 15 已分配字符与
 * Python casefold 一致），并单独处理 Cherokee（casefold 以大写为准）、ı（U+0131 不折为 i）、ẞ（U+1E9E → ss）。
 */
function casefoldChar(ch: string): string {
  const cp = ch.codePointAt(0)!;
  if ((cp >= 0x13a0 && cp <= 0x13f5) || cp === 0x0131) return ch;
  if (cp >= 0xab70 && cp <= 0xabbf) return String.fromCodePoint(cp - 0x97d0);
  if (cp >= 0x13f8 && cp <= 0x13fd) return String.fromCodePoint(cp - 8);
  if (cp === 0x1e9e) return 'ss';
  return ch.toUpperCase().toLowerCase();
}

function casefold(value: string): string {
  let folded = '';
  for (const ch of value.normalize('NFC')) folded += casefoldChar(ch);
  return folded;
}

/** 从正文提取 [[目标]] / [[目标|显示]] 的目标；用于 mock 与前端兜底。 */
export function parseWikiLinks(content: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const match of content.matchAll(WIKI_LINK_RE)) {
    const target = cleanTarget(match[1]);
    if (!target) continue;
    const key = casefold(target);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(target);
    if (result.length >= 200) break;
  }
  return result;
}

export function cleanTarget(raw: string): string {
  return raw.split('|', 1)[0].split('#', 1)[0].trim().normalize('NFC');
}

export function parseWikiLink(raw: string): ParsedWikiLink | null {
  const [targetPart, ...labelParts] = raw.split('|');
  const target = cleanTarget(targetPart ?? '');
  if (!target) return null;
  const label = labelParts.join('|').trim() || target;
  return { target, label };
}

function fold(value: string): string {
  return casefold(value);
}

function pathKeys(note: GraphNote): string[] {
  const prefix = note.category_path ? `${note.category_path}/` : '';
  return [fold(`${prefix}${note.title}`), fold(`${prefix}${note.slug}`)];
}

interface CategoryWikiIndex {
  byTitle: Map<string, GraphNote>;
  byPath: Map<string, GraphNote>;
}

export interface WikiLinkIndex {
  resolve(target: string, currentCategory: string): GraphNote | null;
}

function addLatest(map: Map<string, GraphNote>, key: string, note: GraphNote): void {
  const existing = map.get(key);
  if (!existing || note.updated_at > existing.updated_at) map.set(key, note);
}

/**
 * 预建按笔记本分组的标题 / 路径索引，供批量解析使用。
 * 同标题取 updated_at 最新的一篇；updated_at 相同时保留输入顺序靠前的笔记。
 */
export function buildWikiLinkIndex(notes: GraphNote[]): WikiLinkIndex {
  const byCategory = new Map<string, CategoryWikiIndex>();
  for (const note of notes) {
    let category = byCategory.get(note.category_path);
    if (!category) {
      category = { byTitle: new Map(), byPath: new Map() };
      byCategory.set(note.category_path, category);
    }
    addLatest(category.byTitle, fold(note.title), note);
    for (const key of pathKeys(note)) addLatest(category.byPath, key, note);
  }
  return {
    resolve(target, currentCategory) {
      const key = fold(cleanTarget(target));
      if (!key) return null;
      const category = byCategory.get(currentCategory);
      if (!category) return null;
      return (key.includes('/') ? category.byPath : category.byTitle).get(key) ?? null;
    },
  };
}

/**
 * 按标题 / 路径解析双链。
 * 双链只在来源笔记所在笔记本内生效：目标必须与来源笔记 category_path 相同，不能跨笔记本引用。
 */
export function resolveWikiLink(
  target: string,
  notes: GraphNote[],
  currentCategory: string,
): GraphNote | null {
  return buildWikiLinkIndex(notes).resolve(target, currentCategory);
}

export function outgoingLinks(note: GraphNote | undefined, notes: GraphNote[]): ResolvedWikiLink[] {
  if (!note) return [];
  const index = buildWikiLinkIndex(notes);
  return (note.links ?? []).map((raw) => {
    const parsed = parseWikiLink(raw) ?? { target: raw, label: raw };
    return {
      ...parsed,
      note: index.resolve(parsed.target, note.category_path),
    };
  });
}

/** 笔记的入链：同一笔记本内哪些笔记的某条双链解析到了当前笔记。 */
export function backlinks(note: GraphNote | undefined, notes: GraphNote[]): GraphNote[] {
  if (!note) return [];
  const index = buildWikiLinkIndex(notes);
  return notes.filter(
    (candidate) =>
      candidate.note_id !== note.note_id &&
      candidate.category_path === note.category_path &&
      (candidate.links ?? []).some(
        (raw) => index.resolve(raw, candidate.category_path)?.note_id === note.note_id,
      ),
  );
}
