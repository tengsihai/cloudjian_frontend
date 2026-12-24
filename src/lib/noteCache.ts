import type { QueryClient } from '@tanstack/react-query';
import { fileIdsInContent } from './embeds';
import type { DirItem, GraphData, GraphNote, NoteSummary } from './types';
import { parseWikiLinks } from './wikiLinks';

export interface SavedNoteSnapshot {
  title: string;
  content: string;
  tags: string[];
  version: number;
  updated_at: number;
}

const SNIPPET_LIMIT = 160;

/** 与笔记列表接口摘要同口径：去掉 Markdown 标记后取前 160 字符。 */
export function snippetFromContent(content: string): string {
  return content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]\s+|\d+\.\s+)/gm, '')
    .replace(/[*_~`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SNIPPET_LIMIT);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function updateSummary(
  item: NoteSummary,
  noteId: string,
  snapshot: SavedNoteSnapshot,
): NoteSummary {
  if (item.note_id !== noteId) return item;
  return {
    ...item,
    title: snapshot.title,
    tags: snapshot.tags,
    version: snapshot.version,
    updated_at: snapshot.updated_at,
    ...('snippet' in item ? { snippet: snippetFromContent(snapshot.content) } : {}),
  };
}

type SortDir = 'asc' | 'desc';

/** 按 updated_at 排序；顺序未变时返回 null，避免无谓替换缓存引用。 */
function sortByUpdated<T extends { updated_at: number }>(
  items: T[],
  dir: SortDir,
): T[] | null {
  if (items.length < 2) return null;
  const sign = dir === 'asc' ? 1 : -1;
  const sorted = [...items].sort((a, b) => (a.updated_at - b.updated_at) * sign);
  for (let index = 0; index < items.length; index += 1) {
    if (sorted[index] !== items[index]) return sorted;
  }
  return null;
}

/** 分页列表跨页重排后按原页大小重新切分，保持 InfiniteData 结构不变。 */
function reorderPages(pages: unknown[], dir: SortDir): unknown[] | null {
  const all: NoteSummary[] = [];
  for (const page of pages) {
    if (!isRecord(page) || !Array.isArray(page.items)) return null;
    all.push(...(page.items as NoteSummary[]));
  }
  const sorted = sortByUpdated(all, dir);
  if (!sorted) return null;
  let offset = 0;
  return pages.map((page) => {
    const record = page as { items: NoteSummary[] };
    const size = record.items.length;
    const items = sorted.slice(offset, offset + size);
    offset += size;
    return { ...record, items };
  });
}

/**
 * 从查询键识别「按 updated_at 排序」的列表及其方向：
 * 中栏 ['notes','pane','mine',dir,sort,sortDir,lang]、首页 ['notes','home',*]（固定 updated desc）、
 * 共享中栏 ['dirs','pane','shared',shareId,dir,sort,sortDir]。
 */
function updatedSortDir(queryKey: readonly unknown[]): SortDir | null {
  if (queryKey[0] === 'notes') {
    if (queryKey[1] === 'pane' && queryKey[4] === 'updated') {
      return queryKey[5] === 'asc' ? 'asc' : 'desc';
    }
    if (queryKey[1] === 'home') return 'desc';
  }
  if (queryKey[0] === 'dirs' && queryKey[1] === 'pane' && queryKey[5] === 'updated') {
    return queryKey[6] === 'asc' ? 'asc' : 'desc';
  }
  return null;
}

function updateNoteListData(
  data: unknown,
  noteId: string,
  snapshot: SavedNoteSnapshot,
  sortDir: SortDir | null,
): unknown {
  if (!isRecord(data)) return data;

  // 中栏自己笔记本使用分页缓存 InfiniteData<NotePage>
  if (Array.isArray(data.pages)) {
    let changed = false;
    let pages = data.pages.map((page) => {
      if (!isRecord(page) || !Array.isArray(page.items)) return page;
      let pageChanged = false;
      const items = (page.items as NoteSummary[]).map((item) => {
        const next = updateSummary(item, noteId, snapshot);
        if (next !== item) pageChanged = true;
        return next;
      });
      if (!pageChanged) return page;
      changed = true;
      return { ...page, items };
    });
    if (sortDir) {
      const nextPages = reorderPages(pages, sortDir);
      if (nextPages) {
        pages = nextPages;
        changed = true;
      }
    }
    return changed ? { ...data, pages } : data;
  }

  // 首页最近 / 共享列表使用单页 NotePage
  if (Array.isArray(data.items)) {
    let changed = false;
    let items = (data.items as NoteSummary[]).map((item) => {
      const next = updateSummary(item, noteId, snapshot);
      if (next !== item) changed = true;
      return next;
    });
    if (sortDir) {
      const nextItems = sortByUpdated(items, sortDir);
      if (nextItems) {
        items = nextItems;
        changed = true;
      }
    }
    return changed ? { ...data, items } : data;
  }
  return data;
}

function updateDirListData(
  data: unknown,
  noteId: string,
  snapshot: SavedNoteSnapshot,
  sortDir: SortDir | null,
): unknown {
  if (!isRecord(data) || !Array.isArray(data.items)) return data;
  let changed = false;
  let items = (data.items as DirItem[]).map((item) => {
    if (item.type !== 'note' || item.note_id !== noteId) return item;
    changed = true;
    return {
      ...item,
      title: snapshot.title,
      updated_at: snapshot.updated_at,
    };
  });
  if (sortDir) {
    const nextItems = sortByUpdated(items, sortDir);
    if (nextItems) {
      items = nextItems;
      changed = true;
    }
  }
  return changed ? { ...data, items } : data;
}

function sameStringList(left: string[] | undefined, right: string[]): boolean {
  if (!Array.isArray(left) || left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((value, index) => value === b[index]);
}

function updateGraphData(
  queryClient: QueryClient,
  noteId: string,
  snapshot: SavedNoteSnapshot,
): boolean {
  let graphLinksChanged = false;
  queryClient.setQueryData<GraphData>(['graph'], (previous) => {
    if (!previous || !Array.isArray(previous.notes)) return previous;
    const index = previous.notes.findIndex((note) => note.note_id === noteId);
    if (index < 0) return previous;
    const note = previous.notes[index];
    const nextLinks = parseWikiLinks(snapshot.content);
    const nextFiles = fileIdsInContent(snapshot.content);
    const linksChanged = !sameStringList(note.links, nextLinks);
    const filesChanged = !sameStringList(note.files, nextFiles);
    graphLinksChanged = linksChanged || filesChanged;

    const nextNote: GraphNote = {
      ...note,
      title: snapshot.title,
      tags: snapshot.tags,
      updated_at: snapshot.updated_at,
      links: nextLinks,
      files: nextFiles,
    };
    const unchanged =
      !graphLinksChanged &&
      note.title === nextNote.title &&
      note.updated_at === nextNote.updated_at &&
      sameStringList(note.tags, nextNote.tags);
    if (unchanged) return previous;
    const notes = previous.notes.slice();
    notes[index] = nextNote;
    return { ...previous, notes };
  });
  return graphLinksChanged;
}

function removeNoteFromListData(data: unknown, noteId: string): unknown {
  if (!isRecord(data)) return data;
  if (Array.isArray(data.pages)) {
    let changed = false;
    const pages = data.pages.map((page) => {
      if (!isRecord(page) || !Array.isArray(page.items)) return page;
      const items = (page.items as NoteSummary[]).filter((item) => item.note_id !== noteId);
      if (items.length === page.items.length) return page;
      changed = true;
      return { ...page, items };
    });
    return changed ? { ...data, pages } : data;
  }
  if (Array.isArray(data.items)) {
    const items = (data.items as NoteSummary[]).filter((item) => item.note_id !== noteId);
    return items.length === data.items.length ? data : { ...data, items };
  }
  return data;
}

function removeNoteFromDirListData(data: unknown, noteId: string): unknown {
  if (!isRecord(data) || !Array.isArray(data.items)) return data;
  const items = data.items as Array<Record<string, unknown>>;
  const next = items.filter((item) => !(item.type === 'note' && item.note_id === noteId));
  return next.length === items.length ? data : { ...data, items: next };
}

function removeNoteFromGraphData(queryClient: QueryClient, noteId: string): void {
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ['graph'] })) {
    const data = query.state.data;
    if (!isRecord(data) || !Array.isArray(data.notes)) continue;
    const graph = data as unknown as GraphData;
    const notes = graph.notes.filter((note) => note.note_id !== noteId);
    if (notes.length === graph.notes.length) continue;
    queryClient.setQueryData(query.queryKey, { ...graph, notes });
  }
}

/**
 * 本地乐观删除：立即从列表 / 目录 / 图谱移除条目并丢弃详情缓存。
 * 不在这里刷新查询，避免后台同步完成前重新拉回仍处于 active 的笔记。
 */
export function applyNoteDeleteLocally(queryClient: QueryClient, noteId: string): void {
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ['notes'] })) {
    const data = query.state.data;
    if (data === undefined) continue;
    const next = removeNoteFromListData(data, noteId);
    if (next !== data) queryClient.setQueryData(query.queryKey, next);
  }
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ['dirs'] })) {
    const data = query.state.data;
    if (data === undefined) continue;
    const next = removeNoteFromDirListData(data, noteId);
    if (next !== data) queryClient.setQueryData(query.queryKey, next);
  }
  removeNoteFromGraphData(queryClient, noteId);
  queryClient.removeQueries({ queryKey: ['note', noteId] });
}

/**
 * 后台删除同步成功后清理缓存并刷新关联查询。
 * 列表 / 目录 / 回收站 / 图谱在后台刷新，不阻塞提示与页面切换。
 */
export function syncNoteCachesAfterDelete(queryClient: QueryClient, noteId: string): void {
  applyNoteDeleteLocally(queryClient, noteId);
  for (const prefix of [['notes'], ['dirs'], ['trash'], ['graph']] as const) {
    void queryClient.invalidateQueries({ queryKey: prefix }).catch(() => undefined);
  }
}

/** 后台删除遇到不可重试失败：重新拉取服务端数据，恢复被乐观移除的笔记。 */
export function invalidateNoteCachesAfterDeleteFailure(
  queryClient: QueryClient,
  noteId: string,
): void {
  for (const prefix of [['notes'], ['dirs'], ['trash'], ['graph'], ['note', noteId]] as const) {
    void queryClient.invalidateQueries({ queryKey: prefix }).catch(() => undefined);
  }
}

/**
 * 自动保存成功后增量同步列表 / 目录 / 图谱缓存，避免每次保存都重取全量接口。
 * 返回图谱引用（双链或附件）是否发生变化，调用方只在变化时再刷新图谱。
 */
export function syncNoteCachesAfterSave(
  queryClient: QueryClient,
  noteId: string,
  snapshot: SavedNoteSnapshot,
): { graphLinksChanged: boolean } {
  // 遍历缓存以读取 queryKey 里的排序信息：按 updated_at 排序的列表在保存后页内重排。
  for (const prefix of [['notes'], ['dirs']] as const) {
    for (const query of queryClient.getQueryCache().findAll({ queryKey: prefix })) {
      const data = query.state.data;
      if (data === undefined) continue;
      const sortDir = updatedSortDir(query.queryKey);
      const next =
        prefix[0] === 'notes'
          ? updateNoteListData(data, noteId, snapshot, sortDir)
          : updateDirListData(data, noteId, snapshot, sortDir);
      if (next !== data) queryClient.setQueryData(query.queryKey, next);
    }
  }
  const graphLinksChanged = updateGraphData(queryClient, noteId, snapshot);
  return { graphLinksChanged };
}
