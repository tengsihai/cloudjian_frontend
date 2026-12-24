import type { QueryClient } from '@tanstack/react-query';
import { api } from './api';
import { isLocalNoteId } from './localNotes';

let editorPreloaded = false;

/** 提前拉取编辑器外壳 chunk（不含 CodeMirror，后者只在进入编辑态时加载）。 */
export function preloadNoteEditor(): void {
  if (editorPreloaded) return;
  editorPreloaded = true;
  void import('../features/note/NoteEditor');
}

/**
 * 预取笔记详情：命中 staleTime 内缓存或已有请求在途时由 React Query 去重，
 * 不会重复发请求。悬停笔记条目或路由进入笔记页时调用，把请求提前到点击 / 懒加载之前。
 */
export function prefetchNote(queryClient: QueryClient, noteId: string | null | undefined): void {
  if (!noteId || isLocalNoteId(noteId)) return;
  void queryClient.prefetchQuery({
    queryKey: ['note', noteId],
    queryFn: ({ signal }) => api.getNote(noteId, { signal }),
    retry: false,
  });
}

export function warmNoteOpen(queryClient: QueryClient, noteId: string): void {
  prefetchNote(queryClient, noteId);
  preloadNoteEditor();
}
