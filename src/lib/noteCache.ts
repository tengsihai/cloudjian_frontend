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

function updateNoteListData(
  data: unknown,
  noteId: string,
  snapshot: SavedNoteSnapshot,
): unknown {
  if (!isRecord(data)) return data;

  // 中栏自己笔记本使用分页缓存 InfiniteData<NotePage>
  if (Array.isArray(data.pages)) {
    let changed = false;
    const pages = data.pages.map((page) => {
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
    return changed ? { ...data, pages } : data;
  }

  // 首页最近 / 共享列表使用单页 NotePage
  if (Array.isArray(data.items)) {
    let changed = false;
    const items = (data.items as NoteSummary[]).map((item) => {
      const next = updateSummary(item, noteId, snapshot);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? { ...data, items } : data;
  }
  return data;
}

function updateDirListData(
  data: unknown,
  noteId: string,
  snapshot: SavedNoteSnapshot,
): unknown {
  if (!isRecord(data) || !Array.isArray(data.items)) return data;
  let changed = false;
  const items = (data.items as DirItem[]).map((item) => {
    if (item.type !== 'note' || item.note_id !== noteId) return item;
    changed = true;
    return {
      ...item,
      title: snapshot.title,
      updated_at: snapshot.updated_at,
    };
  });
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

/**
 * 自动保存成功后增量同步列表 / 目录 / 图谱缓存，避免每次保存都重取全量接口。
 * 返回图谱引用（双链或附件）是否发生变化，调用方只在变化时再刷新图谱。
 */
export function syncNoteCachesAfterSave(
  queryClient: QueryClient,
  noteId: string,
  snapshot: SavedNoteSnapshot,
): { graphLinksChanged: boolean } {
  queryClient.setQueriesData({ queryKey: ['notes'] }, (data) =>
    updateNoteListData(data, noteId, snapshot),
  );
  queryClient.setQueriesData({ queryKey: ['dirs'] }, (data) =>
    updateDirListData(data, noteId, snapshot),
  );
  const graphLinksChanged = updateGraphData(queryClient, noteId, snapshot);
  return { graphLinksChanged };
}
