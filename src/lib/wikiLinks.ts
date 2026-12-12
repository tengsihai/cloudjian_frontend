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

/** 从正文提取 [[目标]] / [[目标|显示]] 的目标；用于 mock 与前端兜底。 */
export function parseWikiLinks(content: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const match of content.matchAll(WIKI_LINK_RE)) {
    const target = cleanTarget(match[1]);
    if (!target) continue;
    const key = target.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(target);
    if (result.length >= 200) break;
  }
  return result;
}

export function cleanTarget(raw: string): string {
  return raw.split('|', 1)[0].split('#', 1)[0].trim();
}

export function parseWikiLink(raw: string): ParsedWikiLink | null {
  const [targetPart, ...labelParts] = raw.split('|');
  const target = cleanTarget(targetPart ?? '');
  if (!target) return null;
  const label = labelParts.join('|').trim() || target;
  return { target, label };
}

function fold(value: string): string {
  return value.normalize('NFC').toLocaleLowerCase();
}

function pathKeys(note: GraphNote): string[] {
  const prefix = note.category_path ? `${note.category_path}/` : '';
  return [fold(`${prefix}${note.title}`), fold(`${prefix}${note.slug}`)];
}

/** 按标题 / 路径解析双链；同名时优先当前笔记所在笔记本。 */
export function resolveWikiLink(
  target: string,
  notes: GraphNote[],
  currentCategory?: string,
): GraphNote | null {
  const key = fold(cleanTarget(target));
  if (!key) return null;
  if (key.includes('/')) {
    return notes.find((note) => pathKeys(note).includes(key)) ?? null;
  }
  const matches = notes.filter((note) => fold(note.title) === key);
  if (!matches.length) return null;
  if (currentCategory) {
    const local = matches.find((note) => note.category_path === currentCategory);
    if (local) return local;
  }
  return [...matches].sort((a, b) => b.updated_at - a.updated_at)[0] ?? null;
}

export function outgoingLinks(note: GraphNote | undefined, notes: GraphNote[]): ResolvedWikiLink[] {
  if (!note) return [];
  return (note.links ?? []).map((raw) => {
    const parsed = parseWikiLink(raw) ?? { target: raw, label: raw };
    return {
      ...parsed,
      note: resolveWikiLink(parsed.target, notes, note.category_path),
    };
  });
}

/** 笔记的入链：哪些笔记的某条双链解析到了当前笔记。 */
export function backlinks(note: GraphNote | undefined, notes: GraphNote[]): GraphNote[] {
  if (!note) return [];
  return notes.filter(
    (candidate) =>
      candidate.note_id !== note.note_id &&
      (candidate.links ?? []).some(
        (raw) => resolveWikiLink(raw, notes, candidate.category_path)?.note_id === note.note_id,
      ),
  );
}
