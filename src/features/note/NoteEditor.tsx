import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, Dropdown, IconButton, Tooltip } from '../../ui';
import CodeMirror from '@uiw/react-codemirror';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { TableStyle, TableTheme, markdownTables } from 'codemirror-markdown-tables';
import { localizeTableLabel } from '../../lib/tableLocale';
import { findHighlight } from '../../lib/findHighlight';
import { languages } from '@codemirror/language-data';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { EditorView } from '@codemirror/view';
import type { MenuProps } from '../../ui';
import { ArrowLeftRight, CloudCheck, CloudDownload, CloudUpload, Copy, Ellipsis, Eye, FileDown, Maximize2, Image, Info, Pencil, Share2, Trash2, Network, Users, Waypoints, X, ZoomIn, ZoomOut } from 'lucide-react';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/errors';
import { canNavigate } from '../../lib/events';
import {
  MAX_IMAGE_BATCH,
  assetIdForUrl,
  hydrateAssetImages,
  imageAccept,
  insertImageBlocks,
  isSvgFile,
  removeImageReference,
  uploadImage,
} from '../../lib/assets';
import {
  findMindMapBlockAt,
  findMindMapBlocks,
  mindmapSvgBlock,
  type MindMapDoc,
} from '../../lib/mindmap';
import { formatDateTime, downloadBlob, downloadUrl, titleFromMarkdown } from '../../lib/format';
import { clampImageWidth, parseImageSrc, replaceImageWidthInMarkdown, rewriteImageMarkdownWidth } from '../../lib/imageSize';
import { extractOutlineHeadings, renderMarkdown, type OutlineHeading } from '../../lib/markdown';
import { patchPreviewHtml } from '../../lib/previewPatch';
import { syncNoteCachesAfterSave } from '../../lib/noteCache';
import { hydrateMermaid } from '../../lib/mermaid';
import { backlinks, resolveWikiLink } from '../../lib/wikiLinks';
import { destroyMindMaps, mountMindMaps } from '../../lib/mindmapView';
import { livePreview } from '../../lib/livePreview';
import { buildMediaEmbedForFile, type EmbedKind } from '../../lib/embeds';
import { hydrateFileMedia } from '../../lib/fileMedia';
import { hydrateCodeCopyButtons } from '../../lib/codeCopy';
import { draftStorageKey, isLocalNoteId, readLocalNote, removeLocalNote, writeLocalNote, type LocalNewNote } from '../../lib/localNotes';
import { storageGet, storageRemove, storageSet } from '../../lib/storage';
import type { EditorMode, NoteDetail } from '../../lib/types';
import { useAuth } from '../../app/AuthContext';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { errorText, useToast } from '../../app/ToastContext';
import { NOTEBOOK_SCOPE_JOB_TYPES, useTaskBusy, useTaskCenter } from '../../app/TaskCenter';
import { TaskBusyOverlay } from '../../components/TaskBusyOverlay';
import { ConfirmDialog, Modal } from '../../components/Overlays';
import { ConflictPanel } from './ConflictPanel';
import { describeSaveStatus } from './saveStatus';
import { DocStats } from './DocStats';
import { EditorToolbar } from './EditorToolbar';
import { FileDrawer } from './FileDrawer';
import { NoteBacklinksFooter } from './NoteBacklinksFooter';
import { NoteOutline } from './NoteOutline';
import { EmbedDialog } from './EmbedDialog';
import { BacklinksDrawer } from './BacklinksDrawer';
import { GraphOverlay, type GraphMode } from '../graph/GraphOverlay';
import { FindPopover } from './FindPopover';
import { insertBlock, insertFileLink } from './editorCommands';
import { PublicShareDialog } from './PublicShareDialog';
import { ShareDrawer } from './ShareDrawer';
import { VersionDrawer } from './VersionDrawer';
import { ImageDrawer } from './ImageDrawer';
import { MindMapModal } from './MindMapModal';
import { TransferNoteModal } from './TransferNoteModal';

type ViewMode = 'wysiwyg' | 'split' | 'code' | 'preview';

/** 表格编辑组件沿用应用主题变量，避免默认配色和明暗主题脱节。 */
const tableTheme = TableTheme.light.with({
  '--tbl-theme-row-background': 'var(--surface)',
  '--tbl-theme-header-row-background': 'var(--hover)',
  '--tbl-theme-even-row-background': 'var(--surface)',
  '--tbl-theme-odd-row-background': 'var(--surface)',
  '--tbl-theme-text-color': 'var(--ink-1)',
  '--tbl-theme-border-color': 'var(--subtle)',
  '--tbl-theme-border-hover-color': 'var(--ink-3)',
  '--tbl-theme-border-active-color': 'var(--accent)',
  '--tbl-theme-outline-color': 'var(--accent)',
  '--tbl-theme-menu-background': 'var(--surface)',
  '--tbl-theme-menu-text-color': 'var(--ink-1)',
  '--tbl-theme-menu-border-color': 'var(--subtle)',
  '--tbl-theme-menu-hover-background': 'var(--hover)',
  '--tbl-theme-menu-hover-text-color': 'var(--ink-1)',
});

/** 表格与菜单沿用应用的字体和字号，避免默认 system-ui 与正文脱节。 */
const tableStyle = TableStyle.default.with({
  '--tbl-style-font-family': 'var(--font)',
  '--tbl-style-font-size': '13px',
  '--tbl-style-menu-font-family': 'var(--font)',
  '--tbl-style-menu-font-size': '13px',
  '--tbl-style-default-header-alignment': 'left',
});

const editorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--ink-1)',
    fontSize: '13px',
    fontFamily: 'var(--mono)',
  },
  '.cm-content': { padding: '18px 20px', caretColor: 'var(--accent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--surface)',
    color: 'var(--ink-3)',
    borderRight: '1px solid var(--subtle)',
  },
  // 当前行底色必须半透明：选区层在内容层下方（z-index: -1），不透明底色会把选中高亮整个盖住
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--hover) 40%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--hover) 40%, transparent)' },
  '.cm-scroller': { lineHeight: '1.75' },
  '&.cm-focused': { outline: 'none' },
});

/** 代码块/内联代码的语法高亮：颜色走主题变量，明暗两套自动切换，避免默认浅色配色在暗色下看不清。 */
const codeHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.self], color: 'var(--info)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--success)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--warning)' },
  { tag: t.comment, color: 'var(--ink-3)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: 'var(--accent)' },
  { tag: [t.typeName, t.className, t.namespace], color: 'var(--warning)' },
  { tag: [t.tagName, t.invalid], color: 'var(--danger)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--info)' },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: 'var(--ink-2)' },
  { tag: t.link, color: 'var(--info)', textDecoration: 'underline' },
]);

const LIGHTBOX_MIN_ZOOM = 0.25;
const LIGHTBOX_MAX_ZOOM = 4;
const LIGHTBOX_ZOOM_STEP = 0.25;

// CodeMirror 配置里这些扩展对象必须保持引用稳定：@uiw/react-codemirror 会在
// extensions / basicSetup / onChange 引用变化时 dispatch reconfigure，逐字重建
// 整个编辑器配置（语法树、表格、所见即所得插件），输入会明显卡顿。
const markdownExtension = markdown({ codeLanguages: languages, base: markdownLanguage });
const highlightExtension = syntaxHighlighting(codeHighlight);
const findHighlightExtension = findHighlight();
const tablesExtension = markdownTables({ theme: tableTheme, style: tableStyle });
const lineWrappingExtension = EditorView.lineWrapping;

type LoadedNote = NoteDetail & { etag: string };

interface DraftPayload {
  etag: string | null;
  title: string;
  content: string;
  tags: string[];
  at: number;
}

interface SaveFailure {
  status: number | null;
  message: string;
}

function toSaveFailure(err: unknown): SaveFailure {
  return {
    status: err instanceof ApiError ? err.status : null,
    message: errorText(err),
  };
}

export function NoteEditor({
  noteId,
  onDirtyChange,
  onDeleted,
}: {
  noteId: string;
  onDirtyChange?: (dirty: boolean) => void;
  onDeleted?: (categoryPath: string) => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { session } = useAuth();
  const userUuid = session?.user.user_uuid ?? '';
  const { profile, uiLang, resolvedTheme } = usePreferences();
  const { toast } = useToast();
  const { track } = useTaskCenter();
  const { t } = useI18n();
  const isLocalNew = isLocalNoteId(noteId);
  const draftKey = draftStorageKey(userUuid, noteId);
  const previewRef = useRef<HTMLDivElement>(null);
  const editorWrapRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const imagePickRef = useRef<HTMLInputElement>(null);
  const location = useLocation();
  // 新建笔记跳转时带 state：直接进编辑态和所见即所得，省掉再点一次「编辑」。
  const openInEditorRef = useRef(
    Boolean((location.state as { editNew?: boolean } | null)?.editNew),
  );

  // 本地新笔记保存后会先写入详情缓存再切到真实 id；从列表进入时也可能已有缓存。
  // 用缓存做初始值，切换 id 时不会先闪一屏空编辑器或骨架屏。
  const cachedNote = isLocalNew ? undefined : queryClient.getQueryData<LoadedNote>(['note', noteId]);

  const [loaded, setLoaded] = useState(Boolean(cachedNote));
  const [localMeta, setLocalMeta] = useState<LocalNewNote | null>(() => (isLocalNoteId(noteId) ? readLocalNote(userUuid, noteId) : null));
  const [title, setTitle] = useState(cachedNote?.title ?? '');
  // 标题输入中的实时值；为空时标题仍由正文第一行推导。
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [content, setContent] = useState(cachedNote?.content ?? '');
  const [tags, setTags] = useState<string[]>(cachedNote?.tags ?? []);
  const [etag, setEtag] = useState<string | null>(cachedNote?.etag ?? null);
  const [updatedAt, setUpdatedAt] = useState(cachedNote?.updated_at ?? 0);
  const [version, setVersion] = useState(cachedNote?.version ?? 1);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<SaveFailure | null>(null);
  // 打开笔记先进入预览；新建笔记首次打开则直接进编辑，点右上角也可切换。
  const [mode, setMode] = useState<ViewMode>(openInEditorRef.current ? 'wysiwyg' : 'preview');
  const [findOpen, setFindOpen] = useState(false);
  const [activeImage, setActiveImage] = useState<{
    src: string;
    displaySrc: string;
    alt: string;
    assetId: string | null;
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null>(null);
  const activeImageElRef = useRef<HTMLImageElement | null>(null);
  const previewResizeCleanupRef = useRef<(() => void) | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [lightboxDragging, setLightboxDragging] = useState(false);
  const lightboxViewportRef = useRef<HTMLDivElement | null>(null);
  const lightboxZoomRef = useRef(1);
  const lightboxZoomAnchorRef = useRef<{ fx: number; fy: number; clientX: number; clientY: number } | null>(null);
  const lightboxDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [conflict, setConflict] = useState<LoadedNote | null>(null);
  const [draft, setDraft] = useState<DraftPayload | null>(null);
  // 分屏时预览等输入停顿再更新，避免每敲一个字整块 HTML（含图片）重建造成闪屏。
  const [previewSource, setPreviewSource] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  const [fileOpen, setFileOpen] = useState(false);
  const [embedKind, setEmbedKind] = useState<EmbedKind | null>(null);
  const [backlinksOpen, setBacklinksOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [graphInitialMode, setGraphInitialMode] = useState<GraphMode>('local');
  const [outlinePinned, setOutlinePinned] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [mindMapOpen, setMindMapOpen] = useState(false);
  const [mindMapEdit, setMindMapEdit] = useState<{ doc: MindMapDoc; from: number; to: number } | null>(null);
  const openMindmapRef = useRef<(source?: string, index?: number) => void>(() => {});
  const deleteImageRef = useRef<(src: string, assetId: string | null) => void>(() => {});
  const resizeImageRef = useRef<(from: number, to: number, src: string, alt: string, width: number) => void>(() => {});
  const [transferMode, setTransferMode] = useState<'move' | 'copy' | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exportConfirm, setExportConfirm] = useState(false);
  const [pdfConfirm, setPdfConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // 保存串行守卫：state 更新是异步的，并发调用需要同步 ref 拦住第二个 PUT。
  const savingRef = useRef(false);
  const saveInFlightRef = useRef<Promise<boolean> | null>(null);
  const etagRef = useRef<string | null>(etag);
  etagRef.current = etag;

  // 保存是异步的：响应回来时若用户已继续输入，不能用旧快照覆盖编辑器。
  const latestRef = useRef({ title: '', content: '', tags: [] as string[] });
  latestRef.current = { title: (titleDraft ?? title).trim(), content, tags };
  // 本地新笔记首次保存后 noteId 会从 local-* 切到真实 id；用 ref 读取最新 id，
  // 避免编辑器扩展依赖 noteId 变化而重建，造成所见即所得内容闪屏。
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  // 已成功写入后端、等待路由切入真实 id 的本地草稿：阻止残留定时器把它重新写回 localStorage，
  // 也避免 transition 提交前再次触发保存造成重复创建。
  const localConvertedRef = useRef<string | null>(null);
  // 自动保存只在输入停顿后才触发，避免在连续键入中途发起保存。
  const lastEditRef = useRef(0);
  // 异步保存续体需要知道编辑器是否仍挂载：创建本地笔记期间用户切走后不能 navigate 拽回。
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const noteQuery = useQuery({
    queryKey: ['note', noteId],
    queryFn: ({ signal }) => api.getNote(noteId, { signal }),
    retry: false,
    enabled: !isLocalNew,
  });

  // 本地新笔记只在进入 / 切换本地草稿时读一次 localStorage。
  // 不能和保存状态（dirty / etag 等）放进同一个 effect：首次保存切到真实 id 时，
  // React Router 的导航是 transition，setDirty / setEtag 会先在旧 local id 下触发渲染；
  // 此时再读已被移除的本地草稿会把 localMeta 清空，闪一屏「本地草稿不存在」。
  useEffect(() => {
    if (!isLocalNew) return;
    const stored = readLocalNote(userUuid, noteId);
    if (!stored) {
      setLocalMeta(null);
      setLoaded(true);
      setMode('wysiwyg');
      return;
    }
    setLocalMeta(stored);
    setTitle(stored.title);
    setContent(stored.content);
    setTags(stored.tags);
    setEtag('');
    setUpdatedAt(stored.updated_at);
    setVersion(1);
    setMode('wysiwyg');
    setLoaded(true);
  }, [isLocalNew, noteId, userUuid]);

  useEffect(() => {
    if (isLocalNew) return;
    const data = noteQuery.data;
    if (!data) return;
    if (loaded) {
      // 已载入后服务端数据变化（重新拉取、分享链接变更等）：本地没有未保存修改时跟随最新，
      // 避免一直沿用旧 ETag 导致下次保存误报 412
      if (dirty || !data.etag || data.etag === etag) return;
      setTitle(data.title);
      setContent(data.content);
      setTags(data.tags);
      setEtag(data.etag);
      setUpdatedAt(data.updated_at);
      setVersion(data.version);
      return;
    }
    const storedTitle = (data.title || '').trim();
    const loadedTitle =
      storedTitle && storedTitle !== t('无标题文档')
        ? storedTitle
        : titleFromMarkdown(data.content, storedTitle || t('无标题文档'));
    setTitle(loadedTitle);
    setContent(data.content);
    setTags(data.tags);
    setEtag(data.etag);
    setUpdatedAt(data.updated_at);
    setVersion(data.version);
    setMode(openInEditorRef.current ? 'wysiwyg' : 'preview');
    setLoaded(true);
    const raw = storageGet(draftKey);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as DraftPayload;
        if (parsed.content && parsed.content !== data.content) setDraft(parsed);
        else storageRemove(draftKey);
      } catch {
        storageRemove(draftKey);
      }
    }
  }, [isLocalNew, noteId, userUuid, noteQuery.data, loaded, dirty, etag, draftKey]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      persistLocalRef.current();
      void saveRef.current();
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!dirty || !loaded || isLocalNew) return undefined;
    const id = window.setTimeout(() => {
      const payload: DraftPayload = { etag, title, content, tags, at: Date.now() };
      const raw = JSON.stringify(payload);
      if (new Blob([raw]).size <= 256 * 1024) storageSet(draftKey, raw);
      else storageRemove(draftKey);
    }, 300);
    return () => window.clearTimeout(id);
  }, [dirty, loaded, isLocalNew, etag, title, content, tags, draftKey]);

  useEffect(() => {
    if (!isLocalNew || !loaded) return undefined;
    const id = window.setTimeout(() => persistLocalRef.current(), 300);
    return () => window.clearTimeout(id);
  }, [isLocalNew, loaded, title, content, tags, titleDraft]);

  const localNote = useMemo<LoadedNote | null>(() => {
    if (!isLocalNew || !localMeta) return null;
    return {
      note_id: noteId,
      slug: '',
      category_path: localMeta.category_path,
      relative_path: localMeta.category_path,
      share_root_name: null,
      share_id: localMeta.share_id,
      level: 'owner',
      title,
      tags,
      created_at: localMeta.created_at,
      updated_at: updatedAt,
      version,
      share_link: null,
      owner_name: null,
      lang: 'zh-CN',
      content,
      etag: '',
      updated_by: null,
      updated_by_name: null,
      contributors: [],
    };
  }, [isLocalNew, localMeta, noteId, title, tags, updatedAt, version, content]);

  const note = isLocalNew ? localNote : noteQuery.data;
  const sharedCanEdit = isLocalNew || note?.level !== 'read';
  const isOwner = isLocalNew || note?.level === 'owner';
  const taskBusy = useTaskBusy({ path: note?.category_path ?? '', types: NOTEBOOK_SCOPE_JOB_TYPES });
  const taskLocked = Boolean(taskBusy);
  const canEdit = sharedCanEdit && !taskLocked;

  // 新建笔记进入编辑器后光标落在标题上，直接输入笔记名。
  useEffect(() => {
    if (!loaded || !canEdit || !openInEditorRef.current) return undefined;
    const id = window.setTimeout(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loaded, canEdit]);

  useEffect(() => {
    // 只有分屏才会展示预览；所见即所得 / 代码模式不做多余的预览状态同步和 Markdown 渲染。
    if (mode !== 'split') return undefined;
    const id = window.setTimeout(() => setPreviewSource(content), 200);
    return () => window.clearTimeout(id);
  }, [content, mode]);

  // 笔记页任意位置按 Ctrl / Cmd + F 都打开正文查找浮窗，而不是浏览器查找。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return;
      if (mode === 'preview') return;
      const view = viewRef.current;
      if (!view || !view.dom.isConnected) return;
      event.preventDefault();
      setFindOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  // 进入预览态时编辑器卸载，查找浮窗一并关闭。
  useEffect(() => {
    if (mode === 'preview') setFindOpen(false);
  }, [mode]);

  // codemirror-markdown-tables 的菜单文案写死为英文，渲染后按当前界面语言替换。
  useEffect(() => {
    const root = editorWrapRef.current;
    if (!root) return undefined;
    const localize = () => {
      root.querySelectorAll<HTMLElement>('.tbl-menu-item-text').forEach((node) => {
        const next = localizeTableLabel(node.textContent ?? '', uiLang);
        // 只改文本节点，保留 Svelte 的注释锚点，避免它后续更新时丢失引用。
        const textNode = Array.from(node.childNodes).find(
          (child) => child.nodeType === Node.TEXT_NODE,
        );
        if (next && textNode && textNode.textContent !== next) textNode.textContent = next;
      });
    };
    localize();
    const observer = new MutationObserver(localize);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [uiLang, mode, canEdit]);

  const graphQuery = useQuery({
    queryKey: ['graph'],
    queryFn: ({ signal }) => api.getGraph({ signal }),
    staleTime: 30_000,
  });
  const graphNotes = graphQuery.data?.notes ?? [];
  const graphNote = graphNotes.find((entry) => entry.note_id === noteId);
  const currentCategory = graphNote?.category_path ?? note?.category_path ?? '';
  const referencingNotes = useMemo(() => backlinks(graphNote, graphNotes), [graphNote, graphNotes]);
  function notePathInNotebook(targetId: string, categoryPath: string) {
    return categoryPath ? `/notes/${targetId}?dir=${encodeURIComponent(categoryPath)}` : `/notes/${targetId}`;
  }
  function openGraphNote(targetId: string) {
    if (!canNavigate()) return;
    navigate(notePathInNotebook(targetId, currentCategory));
  }
  const openWikiLinkRef = useRef<(target: string) => void>(() => {});
  openWikiLinkRef.current = (target: string) => {
    void (async () => {
      let notes = queryClient.getQueryData<{ notes: typeof graphNotes }>(['graph'])?.notes;
      if (!notes) {
        notes = (
          await queryClient.fetchQuery({
            queryKey: ['graph'],
            queryFn: ({ signal }) => api.getGraph({ signal }),
          })
        ).notes;
      }
      // 双链只在当前笔记所在笔记本内解析，不能跨笔记本引用。
      const found = resolveWikiLink(target, notes, currentCategory);
      if (!found) {
        toast(t('笔记不存在'), 'error');
        return;
      }
      if (!canNavigate()) return;
      navigate(notePathInNotebook(found.note_id, found.category_path));
    })();
  };

  const previewText = mode === 'split' ? previewSource : content;
  const showPreviewHtml = mode === 'preview' || mode === 'split' || !canEdit;
  // 大纲跟随当前可见正文：分屏 / 预览与预览 DOM 同源，编辑模式跟随编辑器内容。
  const outlineInput = showPreviewHtml ? previewText : content;
  const [outlineSource, setOutlineSource] = useState(outlineInput);
  useEffect(() => {
    if (outlineSource === outlineInput) return undefined;
    // 输入时短暂防抖，避免大文档逐字跑完整 Markdown 词法分析；关闭时也要计算以决定入口显隐。
    const id = window.setTimeout(() => setOutlineSource(outlineInput), 180);
    return () => window.clearTimeout(id);
  }, [outlineInput, outlineSource]);
  const outlineHeadings = useMemo(
    () => extractOutlineHeadings(outlineSource).filter((heading) => heading.level <= 2),
    [outlineSource],
  );
  const outlineLineCount = useMemo(() => Math.max(1, outlineSource.split('\n').length), [outlineSource]);
  useEffect(() => {
    if (outlinePinned && outlineHeadings.length === 0) setOutlinePinned(false);
  }, [outlinePinned, outlineHeadings.length]);

  const previewHtml = useMemo(
    () => (showPreviewHtml ? renderMarkdown(previewText || t('_还没有内容_')) : ''),
    [showPreviewHtml, previewText, t],
  );

  // 分屏 / 预览的 HTML 增量打补丁：只替换真正变化的节点，避免每次刷新重建整块预览造成闪屏。
  useLayoutEffect(() => {
    if (!showPreviewHtml) return;
    const container = previewRef.current;
    if (!container) return;
    patchPreviewHtml(container, previewHtml);
  }, [previewHtml, showPreviewHtml, mode, loaded]);

  useEffect(() => {
    if (!showPreviewHtml) return undefined;
    const id = window.setTimeout(() => {
      const container = previewRef.current;
      if (!container) return;
      void hydrateAssetImages(container, noteIdRef.current);
      void hydrateFileMedia(container);
      hydrateCodeCopyButtons(container);
      void mountMindMaps(container);
      void hydrateMermaid(container, resolvedTheme);
      if (!canEdit) return;
      container.querySelectorAll<HTMLElement>('.md-mindmap-preview, .md-svg.md-mindmap-svg').forEach((node, index) => {
        if (node.querySelector('[data-mindmap-edit]')) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'md-mindmap-edit';
        button.dataset.mindmapEdit = String(index);
        button.textContent = t('编辑');
        button.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          const root = previewRef.current;
          const currentIndex = root
            ? Array.from(root.querySelectorAll<HTMLElement>('.md-mindmap-preview, .md-svg.md-mindmap-svg')).indexOf(node)
            : -1;
          openMindmapRef.current(undefined, currentIndex >= 0 ? currentIndex : index);
        });
        node.appendChild(button);
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [previewText, previewHtml, showPreviewHtml, mode, canEdit, t, resolvedTheme, loaded]);

  // 思维导图实例只随预览容器销毁 / 切换笔记清理，不随每次输入或本地新笔记首次保存重建。
  useEffect(() => {
    if (!showPreviewHtml) return undefined;
    const container = previewRef.current;
    if (!container) return undefined;
    return () => destroyMindMaps(container);
  }, [showPreviewHtml, loaded]);

  // 预览 / 分屏里的图片可选中：点图片后在图片上方显示全屏与删除按钮。
  useEffect(() => {
    const node = previewRef.current;
    if (!node) return undefined;
    const onClick = (event: MouseEvent) => {
      const image = (event.target as HTMLElement | null)?.closest('img');
      if (!image) {
        activeImageElRef.current = null;
        setActiveImage(null);
        return;
      }
      const rect = image.getBoundingClientRect();
      const displaySrc = image.getAttribute('src') ?? '';
      const src = image.dataset.assetSrc ?? displaySrc;
      activeImageElRef.current = image;
      setActiveImage({
        src,
        displaySrc,
        alt: image.alt,
        assetId: image.dataset.assetId ?? assetIdForUrl(src),
        left: rect.left,
        top: Math.max(8, rect.top - 40),
        right: rect.right,
        bottom: rect.bottom,
      });
    };
    node.addEventListener('click', onClick);
    return () => node.removeEventListener('click', onClick);
  }, [content, mode, canEdit]);

  useEffect(() => {
    if (!activeImage) return undefined;
    const clear = () => {
      previewResizeCleanupRef.current?.();
      activeImageElRef.current = null;
      setActiveImage(null);
    };
    window.addEventListener('scroll', clear, true);
    window.addEventListener('resize', clear);
    return () => {
      window.removeEventListener('scroll', clear, true);
      window.removeEventListener('resize', clear);
    };
  }, [activeImage]);

  useEffect(() => () => previewResizeCleanupRef.current?.(), []);

  const applyLightboxZoom = useCallback((nextZoom: number, clientX?: number, clientY?: number) => {
    const clamped = Math.min(
      LIGHTBOX_MAX_ZOOM,
      Math.max(LIGHTBOX_MIN_ZOOM, Math.round(nextZoom * 100) / 100),
    );
    if (clamped === lightboxZoomRef.current) return;
    const viewport = lightboxViewportRef.current;
    const image = viewport?.querySelector<HTMLImageElement>('.image-lightbox');
    if (viewport && image) {
      const rect = image.getBoundingClientRect();
      const viewportRect = viewport.getBoundingClientRect();
      const anchorX = clientX ?? viewportRect.left + viewportRect.width / 2;
      const anchorY = clientY ?? viewportRect.top + viewportRect.height / 2;
      if (rect.width > 0 && rect.height > 0) {
        // 记录锚点在图片中的相对位置，渲染后据此调整滚动，使指针下的内容保持不动。
        lightboxZoomAnchorRef.current = {
          fx: (anchorX - rect.left) / rect.width,
          fy: (anchorY - rect.top) / rect.height,
          clientX: anchorX,
          clientY: anchorY,
        };
      }
    }
    lightboxZoomRef.current = clamped;
    setLightboxZoom(clamped);
  }, []);

  const openLightbox = useCallback((src: string, alt: string) => {
    lightboxZoomAnchorRef.current = null;
    lightboxDragRef.current = null;
    lightboxZoomRef.current = 1;
    setLightboxZoom(1);
    setLightboxDragging(false);
    setLightbox({ src, alt });
  }, []);

  const closeLightbox = useCallback(() => {
    lightboxZoomAnchorRef.current = null;
    lightboxDragRef.current = null;
    lightboxZoomRef.current = 1;
    setLightboxZoom(1);
    setLightboxDragging(false);
    setLightbox(null);
  }, []);

  // 缩放后按锚点调整滚动位置，保持指针（或视口中心）下的图片内容不动。
  useLayoutEffect(() => {
    const anchor = lightboxZoomAnchorRef.current;
    if (!lightbox || !anchor) return;
    const viewport = lightboxViewportRef.current;
    const image = viewport?.querySelector<HTMLImageElement>('.image-lightbox');
    lightboxZoomAnchorRef.current = null;
    if (!viewport || !image) return;
    const rect = image.getBoundingClientRect();
    viewport.scrollLeft += rect.left + anchor.fx * rect.width - anchor.clientX;
    viewport.scrollTop += rect.top + anchor.fy * rect.height - anchor.clientY;
  }, [lightbox, lightboxZoom]);

  // 滚轮以指针位置为中心缩放全屏预览图片。用回调 ref 绑定：弹窗内容经 Portal / Presence
  // 挂载，effect 首次执行时 viewport 节点还不存在，回调 ref 能在节点真正挂载时拿到它。
  const lightboxWheelCleanupRef = useRef<(() => void) | null>(null);
  const attachLightboxViewport = useCallback(
    (node: HTMLDivElement | null) => {
      lightboxWheelCleanupRef.current?.();
      lightboxWheelCleanupRef.current = null;
      lightboxViewportRef.current = node;
      if (!node) return;
      const onWheel = (event: WheelEvent) => {
        if (!event.deltaY) return;
        event.preventDefault();
        const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
        applyLightboxZoom(lightboxZoomRef.current * factor, event.clientX, event.clientY);
      };
      node.addEventListener('wheel', onWheel, { passive: false });
      lightboxWheelCleanupRef.current = () => node.removeEventListener('wheel', onWheel);
    },
    [applyLightboxZoom],
  );

  function startLightboxDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const viewport = lightboxViewportRef.current;
    if (!viewport) return;
    if (viewport.scrollWidth <= viewport.clientWidth && viewport.scrollHeight <= viewport.clientHeight) return;
    event.preventDefault();
    lightboxDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
    };
    viewport.setPointerCapture(event.pointerId);
    setLightboxDragging(true);
  }

  function moveLightboxDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = lightboxDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const viewport = lightboxViewportRef.current;
    if (!viewport) return;
    viewport.scrollLeft = drag.scrollLeft - (event.clientX - drag.startX);
    viewport.scrollTop = drag.scrollTop - (event.clientY - drag.startY);
  }

  function endLightboxDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = lightboxDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    lightboxDragRef.current = null;
    const viewport = lightboxViewportRef.current;
    if (viewport?.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    setLightboxDragging(false);
  }

  function resizePreviewImage(src: string, alt: string, width: number) {
    if (!canEdit) return;
    const result = replaceImageWidthInMarkdown(content, src, alt, width);
    if (!result) return;
    setContent(result.next);
    setDirty(true);
  }

  function startPreviewImageResize(
    event: ReactPointerEvent<HTMLButtonElement>,
    active: NonNullable<typeof activeImage>,
  ) {
    if (event.button !== 0) return;
    const image = activeImageElRef.current;
    if (!image) return;
    event.preventDefault();
    event.stopPropagation();
    previewResizeCleanupRef.current?.();
    const startX = event.clientX;
    const startWidth = Math.round(image.getBoundingClientRect().width);
    let nextWidth = startWidth;
    let moved = false;
    const onMove = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - startX;
      if (!delta) return;
      moved = true;
      nextWidth = clampImageWidth(startWidth + delta);
      image.style.width = `${nextWidth}px`;
    };
    const finish = () => {
      previewResizeCleanupRef.current?.();
      previewResizeCleanupRef.current = null;
      activeImageElRef.current = null;
      setActiveImage(null);
      if (moved && nextWidth !== startWidth) {
        resizePreviewImage(active.src, active.alt, nextWidth);
      }
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
    previewResizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  async function deleteImageReference(src: string, assetId: string | null) {
    if (!isOwner || !canEdit || imageBusy || conflict) return;
    const next = removeImageReference(content, src);
    if (next === content) {
      toast(t('没有找到图片引用'), 'error');
      return;
    }
    setActiveImage(null);
    setImageBusy(true);
    setContent(next);
    setDirty(true);
    try {
      if (etag) {
        // 自动保存在途时先等它结束并拿到最新 ETag，避免并发 PUT 用旧 ETag 误报 412。
        const pending = saveInFlightRef.current;
        if (pending) {
          const finished = await pending;
          if (!finished) return;
        }
        const latestEtag = etagRef.current;
        if (!latestEtag) return;
        const ok = await commit(
          {
            title: documentTitle(next),
            content: next,
            tags,
            etag: latestEtag,
          },
          true,
        );
        if (ok && assetId && isOwner) {
          try {
            await api.deleteAsset(assetId);
            toast(t('图片已删除'));
          } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
              toast(t('图片仍被其他笔记引用，已只移除本文引用'), 'info');
            } else {
              toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error');
            }
          }
        }
      }
    } finally {
      setImageBusy(false);
    }
  }

  deleteImageRef.current = (src, assetId) => {
    void deleteImageReference(src, assetId);
  };

  resizeImageRef.current = (from, to, src, _alt, width) => {
    const view = viewRef.current;
    if (!view) return;
    if (from < 0 || to > view.state.doc.length || from >= to) return;
    const current = view.state.sliceDoc(from, to);
    const match = /^!\[[^\]]*\]\(([^)\s]+)/.exec(current);
    if (!match || parseImageSrc(match[1]).src !== src) return;
    const next = rewriteImageMarkdownWidth(current, width);
    if (!next || next === current) return;
    view.dispatch({ changes: { from, to, insert: next } });
  };

  // livePreview 的 handlers 走 ref 转发，保证扩展实例稳定、不随每次渲染或本地新笔记 id 切换重建。
  const livePreviewExtension = useMemo(
    () =>
      livePreview({
        getNoteId: () => noteIdRef.current,
        onFullscreen: (src, alt) => openLightbox(src, alt),
        onDelete: (src, _alt, assetId) => deleteImageRef.current(src, assetId),
        canDelete: isOwner && canEdit,
        onResize: (from, to, src, alt, width) => resizeImageRef.current(from, to, src, alt, width),
        onEditMindmap: (source) => openMindmapRef.current(source),
        onWikiLink: (target) => openWikiLinkRef.current(target),
      }),
    [openLightbox, isOwner, canEdit],
  );

  const editorExtensions = useMemo(
    () => [
      findHighlightExtension,
      markdownExtension,
      highlightExtension,
      lineWrappingExtension,
      editorTheme,
      // 只有所见即所得使用可交互表格；分屏左侧与代码模式都必须保持 Markdown 源码。
      ...(mode === 'wysiwyg' ? [tablesExtension, livePreviewExtension] : []),
    ],
    [livePreviewExtension, mode],
  );

  const editorBasicSetup = useMemo(
    () => ({
      lineNumbers: mode !== 'wysiwyg',
      foldGutter: false,
      autocompletion: false,
      highlightActiveLine: true,
      bracketMatching: true,
      closeBrackets: true,
      // 正文搜索由自定义浮窗接管，禁用 CodeMirror 自带的 Mod-F 面板。
      searchKeymap: false,
    }),
    [mode],
  );

  const handleCreateEditor = useCallback((view: EditorView) => {
    viewRef.current = view;
  }, []);

  const handleEditorChange = useCallback((value: string) => {
    lastEditRef.current = Date.now();
    setContent(value);
    setDirty(true);
  }, []);

  async function refetchServer() {
    const fresh = await api.getNote(noteId);
    // 冲突时读到的服务端版本也要写回缓存，避免「放弃我的修改」后再离开/返回仍沿用旧 ETag
    queryClient.setQueryData(['note', noteId], fresh);
    setConflict(fresh);
  }

  async function commit(
    input: {
      title: string;
      content: string;
      tags: string[];
      etag: string;
    },
    manual = false,
  ): Promise<boolean> {
    // 同一时刻只允许一个 PUT，避免并发请求携带同一旧 ETag 后触发误报 412。
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    const run = (async (): Promise<boolean> => {
      try {
        const result = await api.saveNote(noteId, input);
        etagRef.current = result.etag;
        // 保存期间又输入了新内容时，不能把旧快照写回编辑器（会吞字、顶回光标）；
        // 此时保留最新内容并继续标脏，等下一次保存。
        const latest = latestRef.current;
        const unchanged =
          latest.content === input.content &&
          latest.title === input.title.trim() &&
          latest.tags.join('\u0000') === input.tags.join('\u0000');
        setEtag(result.etag);
        setUpdatedAt(result.updated_at);
        setVersion(result.version);
        if (unchanged) {
          setTitle(input.title);
          setContent(input.content);
          setTags(input.tags);
          setDirty(false);
          setDraft(null);
          storageRemove(draftKey);
        }
        // 保存成功后必须同步笔记详情缓存，否则离开再回来会命中旧的 ETag，下次保存误报 412
        queryClient.setQueryData<LoadedNote>(['note', noteId], (prev) =>
          prev
            ? {
                ...prev,
                title: input.title,
                content: input.content,
                tags: input.tags,
                version: result.version,
                updated_at: result.updated_at,
                etag: result.etag,
              }
            : prev,
        );
        // 列表 / 目录 / 图谱增量更新，避免每次自动保存都全量重取接口；
        // 只有正文里的双链或附件引用变化时才刷新全量图谱。
        const { graphLinksChanged } = syncNoteCachesAfterSave(queryClient, noteId, {
          title: input.title,
          content: input.content,
          tags: input.tags,
          version: result.version,
          updated_at: result.updated_at,
        });
        // 版本列表只在版本抽屉打开时处于 active，默认不会产生网络请求。
        void queryClient.invalidateQueries({ queryKey: ['versions', noteId] });
        if (graphLinksChanged) {
          void queryClient.invalidateQueries({ queryKey: ['graph'] });
        }
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 412) {
          try {
            await refetchServer();
          } catch (refreshErr) {
            const failure = toSaveFailure(refreshErr);
            setSaveError(failure);
            persistDraftNow();
            if (manual) toast(t('保存失败：{msg}', { msg: failure.message }), 'error');
          }
          return false;
        }
        const failure = toSaveFailure(err);
        // 409 资源忙时暂缓自动保存（saveNow 按 status 判断）；其他失败保留草稿，
        // 下次输入 / 网络恢复 / 手动重试继续保存。413 内容不丢且不标记已保存。
        setSaveError(failure);
        persistDraftNow();
        if (manual) toast(t('保存失败：{msg}', { msg: failure.message }), 'error');
        return false;
      }
    })();
    const task = (async (): Promise<boolean> => {
      try {
        return await run;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    })();
    saveInFlightRef.current = task;
    try {
      return await task;
    } finally {
      if (saveInFlightRef.current === task) saveInFlightRef.current = null;
    }
  }

  /** 标题优先取标题输入值；为空时回退正文首行。 */
  function documentTitle(nextContent?: string) {
    const typed = (titleDraft ?? title).trim();
    if (typed) return typed;
    return nextContent ? titleFromMarkdown(nextContent, t('无标题文档')) : t('无标题文档');
  }

  /** 标题只改标题字段，不再把 `# 标题` 写进正文。 */
  function changeTitle(value: string) {
    lastEditRef.current = Date.now();
    setTitleDraft(value);
    setDirty(true);
  }

  /** 结束标题输入：去掉首尾空格，空标题回退到「无标题文档」。 */
  function finishTitleEditing() {
    if (titleDraft === null) return;
    const next = titleDraft.trim();
    setTitle(next || (isLocalNew ? '' : t('无标题文档')));
    setTitleDraft(null);
    if (dirty) window.setTimeout(() => void saveRef.current(), 0);
  }

  function persistLocalDraft() {
    if (!isLocalNew || !localMeta || localConvertedRef.current === noteId) return;
    writeLocalNote(userUuid, {
      ...localMeta,
      title: (titleDraft ?? title).trim(),
      content,
      tags,
      updated_at: Date.now(),
    });
  }

  /** 关闭/切走前同步落本地缓存；新笔记写本地草稿，已有笔记写 draftKey。 */
  function persistDraftNow() {
    if (!loaded) return;
    if (isLocalNew) {
      persistLocalDraft();
      return;
    }
    if (!dirty) return;
    const payload: DraftPayload = { etag, title: (titleDraft ?? title).trim(), content, tags, at: Date.now() };
    const raw = JSON.stringify(payload);
    if (new Blob([raw]).size <= 256 * 1024) storageSet(draftKey, raw);
  }

  async function saveLocal(manual = false): Promise<boolean> {
    if (!localMeta || savingRef.current || localConvertedRef.current === noteId) return false;
    const nextTitle = (titleDraft ?? title).trim();
    persistLocalDraft();
    // 没有标题：只留在本地，不创建后端笔记。
    if (!nextTitle) {
      setDirty(false);
      setSaveError(null);
      return true;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    const snapshot = latestRef.current;
    try {
      const created = await api.createNote({
        title: nextTitle || snapshot.title,
        category_path: localMeta.category_path,
        share_id: localMeta.share_id,
        content: snapshot.content,
        tags: snapshot.tags,
      });
      let detail = created.detail;
      const matchesDetail = (latest: typeof snapshot) =>
        latest.content === detail.content &&
        (latest.title || detail.title) === detail.title &&
        latest.tags.join('\u0000') === detail.tags.join('\u0000');
      const syncLatest = async (latest: typeof snapshot) => {
        const nextTitleAfter = latest.title || detail.title;
        try {
          const saved = await api.saveNote(created.note_id, {
            title: nextTitleAfter,
            content: latest.content,
            tags: latest.tags,
            etag: detail.etag,
          });
          detail = {
            ...detail,
            title: nextTitleAfter,
            content: latest.content,
            tags: latest.tags,
            etag: saved.etag,
            version: saved.version,
            updated_at: saved.updated_at,
          };
        } catch {
          // 补存失败不阻断切换：保留最新内容并继续标脏，稍后自动保存重试。
          detail = { ...detail, title: nextTitleAfter, content: latest.content, tags: latest.tags };
        }
      };
      // 创建请求期间可能又输入了内容；补存直到追上编辑器，避免首屏内容落后。
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const after = latestRef.current;
        if (matchesDetail(after)) break;
        await syncLatest(after);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notes'] }),
        queryClient.invalidateQueries({ queryKey: ['dirs'] }),
        queryClient.invalidateQueries({ queryKey: ['shares'] }),
        queryClient.invalidateQueries({ queryKey: ['graph'] }),
      ]);
      // 等待期间仍可能继续输入：切换前再同步一次，剩余差异交给真实笔记的自动保存。
      if (!matchesDetail(latestRef.current)) await syncLatest(latestRef.current);
      const latest = latestRef.current;
      const synced = matchesDetail(latest);
      localConvertedRef.current = noteId;
      removeLocalNote(userUuid, noteId);
      // 先把详情写进缓存：编辑器切到真实 id 时直接渲染，不会闪骨架屏。
      queryClient.setQueryData(['note', created.note_id], detail);
      // 创建请求期间用户切到别的笔记时编辑器已卸载：只落缓存并清理本地草稿，
      // 不再 navigate 把用户拽回新建的笔记。
      if (!mountedRef.current) return true;
      setEtag(detail.etag);
      setUpdatedAt(detail.updated_at);
      setVersion(detail.version);
      if (synced) {
        setTitle(latest.title || detail.title);
        setDirty(false);
        setDraft(null);
        storageRemove(draftKey);
      } else {
        setDirty(true);
      }
      const base = location.pathname.split('/').slice(0, -1).join('/');
      navigate(`${base}/${created.note_id}${location.search}`, {
        replace: true,
        state: { editNew: true, savedLocalId: noteId },
      });
      return true;
    } catch (err) {
      // 卸载后不要再写旧闭包里的本地草稿或提示，避免覆盖卸载前刚落的草稿。
      if (!mountedRef.current) return false;
      const failure = toSaveFailure(err);
      setSaveError(failure);
      persistLocalDraft();
      if (manual) toast(t('保存失败：{msg}', { msg: failure.message }), 'error');
      return false;
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  async function saveNow(options: { manual?: boolean } = {}): Promise<boolean> {
    if (savingRef.current) {
      if (options.manual) toast(t('正在保存，请稍候'));
      return false;
    }
    if (conflict) return false;
    // 409 暂缓自动保存；手动保存 / 重试仍允许立即试探。
    if (!options.manual && saveError?.status === 409) return false;
    if (isLocalNew) return saveLocal(options.manual);
    if (!etag || !canEdit) return false;
    if (!dirty) return true;
    return commit({ title: documentTitle(), content, tags, etag }, options.manual);
  }

  const saveRef = useRef(saveNow);
  saveRef.current = saveNow;
  const persistLocalRef = useRef(persistDraftNow);
  persistLocalRef.current = persistDraftNow;

  // 路由切换 / 登出等导致编辑器卸载时，300ms 草稿防抖定时器会被清理；
  // 卸载前同步兜底写一次本地草稿，避免最后一段输入丢失。
  useEffect(
    () => () => {
      if (dirtyRef.current) persistLocalRef.current();
    },
    [],
  );

  useEffect(() => {
    const handler = () => {
      void saveRef.current();
    };
    window.addEventListener('cloudjian:save', handler);
    return () => window.removeEventListener('cloudjian:save', handler);
  }, []);

  const autoSavePaused = saveError?.status === 409;

  useEffect(() => {
    if (!loaded || !canEdit || !dirty || conflict || autoSavePaused) return undefined;
    // 停顿 3 秒后自动保存；连续输入会不断重置计时，避免保存响应打断输入。
    const id = window.setTimeout(() => void saveRef.current(), 3_000);
    return () => window.clearTimeout(id);
  }, [loaded, canEdit, dirty, conflict, autoSavePaused, content, title, titleDraft, tags, isLocalNew, noteId]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') return;
      persistLocalRef.current();
      if (dirty) void saveRef.current();
    };
    const onPageHide = () => {
      persistLocalRef.current();
      if (dirty) void saveRef.current();
    };
    const onOnline = () => {
      if (dirty) void saveRef.current();
    };
    const onBlur = () => {
      if (!dirty) return;
      persistLocalRef.current();
      void saveRef.current();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('blur', onBlur);
    };
  }, [dirty]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        // 只有手动保存才提示，避免自动保存频繁打断写作。
        void saveRef.current({ manual: true }).then((ok) => {
          if (ok) toast(t('保存成功'));
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [t, toast]);

  async function applyMerged(merged: string) {
    if (!conflict) return;
    const mergedTitle = documentTitle(merged);
    const ok = await commit(
      {
        title: mergedTitle,
        content: merged,
        tags,
        etag: conflict.etag,
      },
      true,
    );
    if (ok) setConflict(null);
  }

  async function overwriteServer() {
    if (!conflict) return;
    const ok = await commit({ title: documentTitle(), content, tags, etag: conflict.etag }, true);
    if (ok) setConflict(null);
  }

  function discardMine() {
    if (!conflict) return;
    setTitle(conflict.title);
    setContent(conflict.content);
    setTags(conflict.tags);
    setEtag(conflict.etag);
    setDirty(false);
    setSaveError(null);
    setConflict(null);
    setDraft(null);
    storageRemove(draftKey);
  }

  function insertImages(blocks: string) {
    const markdownBlocks = blocks.split('\n\n');
    const view = viewRef.current;
    if (view?.dom.isConnected) {
      // 上传可能耗时数秒，期间用户可能继续输入；始终从活文档与当前选区计算插入位置，
      // 不能使用发起上传那次渲染的 content 快照，否则会覆盖新输入并让选区错位。
      const doc = view.state.doc.toString();
      const selection = view.state.selection.main;
      const result = insertImageBlocks(doc, markdownBlocks, selection.from, selection.to);
      view.dispatch({
        changes: { from: result.from, to: result.to, insert: result.insert },
        selection: { anchor: result.caret },
      });
      view.focus();
    } else {
      // 预览模式没有 CodeMirror 实例；用函数式更新基于最新正文追加，避免旧闭包覆盖输入。
      setContent((prev) =>
        insertImageBlocks(prev, markdownBlocks, prev.length, prev.length).next,
      );
    }
    setDirty(true);
    setImageOpen(false);
  }

  /** 打开导图弹窗；带 source 时按内容匹配，带 index 时按预览里的第 N 张导图定位。 */
  function openMindmap(source?: string, index?: number) {
    const view = viewRef.current;
    const text = view?.state.doc.toString() ?? content;
    const blocks = findMindMapBlocks(text);
    const block = source !== undefined
      ? blocks.find((item) => item.source === source)
      : index !== undefined
        ? blocks[index]
        : findMindMapBlockAt(text, view?.state.selection.main.from ?? 0);
    setMindMapEdit(block?.doc ? { doc: block.doc, from: block.from, to: block.to } : null);
    setMindMapOpen(true);
  }
  openMindmapRef.current = openMindmap;

  function closeMindmap() {
    setMindMapOpen(false);
    setMindMapEdit(null);
  }

  function insertMindmap(doc: MindMapDoc, svg: string) {
    const block = mindmapSvgBlock(svg, doc);
    const view = viewRef.current;
    if (view && mindMapEdit) {
      // 弹窗打开期间正文若被外部改动，只在原区间仍存在时才替换。
      const target = findMindMapBlocks(view.state.doc.toString()).find(
        (item) => item.from === mindMapEdit.from && item.to === mindMapEdit.to,
      );
      if (target) {
        view.dispatch({
          changes: { from: target.from, to: target.to, insert: block },
          selection: { anchor: target.from + block.length },
        });
        setDirty(true);
        setMindMapEdit(null);
        return;
      }
    }
    if (view) {
      insertBlock(view, block);
    } else if (mindMapEdit) {
      // 预览模式没有 CodeMirror 实例，直接按原区间替换正文。
      setContent((prev) => `${prev.slice(0, mindMapEdit.from)}${block}${prev.slice(mindMapEdit.to)}`);
    } else {
      setContent((prev) => `${prev}${prev ? '\n\n' : ''}${block}\n`);
    }
    setDirty(true);
    setMindMapEdit(null);
  }

  function pickImages() {
    imagePickRef.current?.click();
  }

  async function uploadDroppedImages(files: File[]) {
    if (!canEdit || !files.length) return;
    if (isLocalNew && files.some((file) => !isSvgFile(file))) {
      toast(t('请先输入标题保存笔记，再插入图片'), 'error');
      return;
    }
    if (files.length > MAX_IMAGE_BATCH) {
      toast(t('一次最多上传 {count} 张图片', { count: MAX_IMAGE_BATCH }), 'error');
      return;
    }
    const blocks: string[] = [];
    let uploadedCount = 0;
    let svgCount = 0;
    const failures: string[] = [];
    for (const file of files) {
      try {
        // 图片一律存公开区，正文写 CDN 地址；SVG 读取源码嵌入正文，不上传。
        const result = await uploadImage(file, { note_id: noteId });
        blocks.push(result.markdown);
        if (result.uploaded) uploadedCount += 1;
        else svgCount += 1;
      } catch (err) {
        failures.push(errorText(err));
      }
    }
    if (blocks.length) {
      insertImages(blocks.join('\n\n'));
      if (uploadedCount && svgCount) {
        toast(t('已插入 {count} 张图片', { count: blocks.length }));
      } else if (svgCount) {
        toast(t('已嵌入 SVG 并插入正文'));
      } else {
        toast(t('已插入 {count} 张图片', { count: uploadedCount }));
      }
    }
    if (failures.length) toast(failures[0], 'error');
  }

  async function deleteNote() {
    if (taskLocked) return;
    setDeleting(true);
    try {
      await api.deleteNote(noteId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['note', noteId] }),
        queryClient.invalidateQueries({ queryKey: ['notes'] }),
        queryClient.invalidateQueries({ queryKey: ['dirs'] }),
        queryClient.invalidateQueries({ queryKey: ['trash'] }),
        queryClient.invalidateQueries({ queryKey: ['graph'] }),
      ]);
      toast(t('笔记已移入回收站'));
      setConfirmDelete(false);
      onDeleted?.(note?.category_path ?? '');
    } catch (err) {
      toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setDeleting(false);
    }
  }

  function exportMarkdown() {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const filename = `${titleFromMarkdown(content, title.trim() || t('无标题文档')).replace(/[\\/:*?"<>|]/g, '-')}.md`;
    downloadBlob(blob, filename);
  }

  async function exportPdf() {
    if (isLocalNew || taskLocked) return;
    try {
      const result = await api.createExport({ note_id: noteId, format: 'pdf' });
      if (result.job_id) {
        track(result.job_id, {
          type: 'export_pdf',
          target: title.trim() || t('无标题文档'),
          noteIds: [noteId],
          onFinish: (job) => {
            if (job.status !== 'done') return;
            void api
              .getExport(job.job_id)
              .then((done) => {
                if (done.download_url) downloadUrl(done.download_url);
              })
              .catch(() => undefined);
          },
          retry: async () => {
            const retried = await api.createExport({ note_id: noteId, format: 'pdf' });
            return retried.job_id;
          },
        });
        toast(t('已开始生成 PDF'));
      } else if (result.download_url) {
        downloadUrl(result.download_url);
      }
    } catch (err) {
      toast(t('导出失败：{msg}', { msg: errorText(err) }), 'error');
    }
  }

  const moreMenu: MenuProps = {
    items: [
      ...(isOwner
        ? [
            { key: 'export', icon: <CloudDownload size={15} />, label: t('导出 Markdown'), disabled: taskLocked },
            { key: 'export-pdf', icon: <FileDown size={15} />, label: t('导出 PDF'), disabled: taskLocked },
            { key: 'move', icon: <ArrowLeftRight size={15} />, label: t('移动到其他笔记本'), disabled: taskLocked },
            { key: 'copy', icon: <Copy size={15} />, label: t('复制到其他笔记本'), disabled: taskLocked },
          ]
        : []),
      { key: 'image', icon: <Image size={15} />, label: t('图片'), disabled: taskLocked },
      { type: 'divider' as const },
      { key: 'stats', icon: <Info size={15} />, label: t('文档信息') },
    ],
    onClick: ({ key }) => {
      if (taskLocked && key !== 'stats') return;
      if (key === 'export') setExportConfirm(true);
      if (key === 'export-pdf') setPdfConfirm(true);
      if (key === 'move') setTransferMode('move');
      if (key === 'copy') setTransferMode('copy');
      if (key === 'image') setImageOpen(true);
      if (key === 'stats') setStatsOpen((prev) => !prev);
    },
  };

  if (!isLocalNew && !loaded && noteQuery.isLoading) {
    return (
      <div className="editor-scroll">
        <div className="editor-inner">
          <div className="skeleton" style={{ width: '62%', height: 30 }} />
          <div className="skeleton" style={{ width: '38%', marginTop: 14 }} />
          <div className="skeleton" style={{ width: '100%', height: 260, marginTop: 30 }} />
        </div>
      </div>
    );
  }

  if (!note) {
    return (
      <div className="empty-state" style={{ height: '100%' }}>
        <strong>{isLocalNew ? t('本地草稿不存在') : t('无法打开这篇笔记')}</strong>
        {!isLocalNew && <span className="caption">{errorText(noteQuery.error)}</span>}
      </div>
    );
  }

  const showEdit = mode !== 'preview' && canEdit;
  const showPreview = mode === 'preview' || mode === 'split' || !canEdit;

  function scrollPreviewToHeading(heading: OutlineHeading, index: number) {
    const root = previewRef.current;
    if (!root) return;
    const candidates = Array.from(root.children).filter(
      (child): child is HTMLElement => /^H[1-6]$/.test(child.tagName),
    );
    const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
    const matches = (element: HTMLElement, item: OutlineHeading) => {
      if (Number(element.tagName.slice(1)) !== item.level) return false;
      const expected = normalize(item.text);
      return !expected || normalize(element.textContent ?? '') === expected;
    };
    // 按顺序对齐大纲与预览标题，跳过仅含图片 / 原始 HTML 等不在大纲中的顶层标题。
    let target: HTMLElement | null = null;
    let cursor = 0;
    for (let outlineIndex = 0; outlineIndex <= index; outlineIndex += 1) {
      const item = outlineHeadings[outlineIndex];
      if (!item) break;
      let found = -1;
      for (let candidateIndex = cursor; candidateIndex < candidates.length; candidateIndex += 1) {
        if (matches(candidates[candidateIndex], item)) {
          found = candidateIndex;
          break;
        }
      }
      if (found < 0) break;
      if (outlineIndex === index) {
        target = candidates[found];
        break;
      }
      cursor = found + 1;
    }
    if (!target) {
      // 行内公式等渲染文本与大纲文本不一致时，退回按序号 / 级别定位。
      const direct = candidates[index] ?? null;
      target =
        direct && Number(direct.tagName.slice(1)) === heading.level
          ? direct
          : candidates.find(
              (candidate) => Number(candidate.tagName.slice(1)) === heading.level,
            ) ?? direct;
    }
    if (!target) return;
    const preview = root.parentElement;
    if (preview && preview.classList.contains('md-preview') && preview.scrollHeight > preview.clientHeight + 1) {
      const top =
        target.getBoundingClientRect().top - preview.getBoundingClientRect().top + preview.scrollTop - 16;
      preview.scrollTo({ top: Math.max(0, top) });
      return;
    }
    const scroller = root.closest<HTMLElement>('.editor-scroll');
    if (!scroller) {
      target.scrollIntoView({ block: 'start' });
      return;
    }
    const titleBar = scroller.querySelector<HTMLElement>('.editor-title-bar');
    const sticky = scroller.querySelector<HTMLElement>('.editor-sticky');
    const offset =
      (titleBar?.getBoundingClientRect().height ?? 48) +
      (sticky?.getBoundingClientRect().height ?? 0) +
      16;
    const top =
      target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - offset;
    scroller.scrollTo({ top: Math.max(0, top) });
  }

  function moveEditorToHeading(line: number) {
    const view = viewRef.current;
    if (!view) return;
    const docLine = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines));
    const prefix = mode === 'wysiwyg' ? /^ {0,3}#{1,6}(?:[ \t]+)?/.exec(docLine.text)?.[0].length ?? 0 : 0;
    view.dispatch({
      selection: { anchor: docLine.from + prefix },
      effects: EditorView.scrollIntoView(docLine.from, { y: 'center' }),
    });
    view.focus();
  }

  function jumpToOutlineHeading(heading: OutlineHeading, index: number) {
    if (showPreview) scrollPreviewToHeading(heading, index);
    if (showEdit) moveEditorToHeading(heading.line);
  }

  function jumpToNoteTop() {
    if (showPreview) {
      const root = previewRef.current;
      const preview = root?.parentElement;
      if (preview && preview.classList.contains('md-preview') && preview.scrollHeight > preview.clientHeight + 1) {
        preview.scrollTo({ top: 0 });
      }
      root?.closest<HTMLElement>('.editor-scroll')?.scrollTo({ top: 0 });
    }
    if (showEdit) {
      const view = viewRef.current;
      if (view) {
        view.dispatch({
          selection: { anchor: 0 },
          effects: EditorView.scrollIntoView(0, { y: 'start' }),
        });
        view.focus();
      }
      toolbarRef.current?.closest<HTMLElement>('.editor-scroll')?.scrollTo({ top: 0 });
    }
  }

  const changeMode = (next: ViewMode) => {
    // 切入分屏时立刻同步当前正文，避免等 200ms 防抖期间显示旧预览或空白。
    if (next === 'split') setPreviewSource(latestRef.current.content);
    setMode(next);
  };
  const derivedTitle = titleDraft ?? (
    isLocalNew ? title : (title.trim() || titleFromMarkdown(content, t('无标题文档')))
  );
  // 正在输入标题时以输入值为准，避免每次按键都被正文推导结果覆盖光标。
  const displayTitle = titleDraft ?? derivedTitle;
  const titleEditable = canEdit && mode !== 'preview';
  const {
    text: saveState,
    className: saveClass,
  } = describeSaveStatus({
    saveErrorStatus: saveError?.status ?? null,
    saving,
    dirty,
    isLocalNew,
    t,
  });

  return (
    <>
      <div ref={mainRef} className={`editor-main${outlinePinned && outlineHeadings.length > 0 ? ' has-outline' : ''}`}>
        <div className="editor-scroll">
        <div className="editor-inner">
          {draft && (
            <div className="draft-bar" style={{ marginBottom: 12 }}>
              <span>
                {t('检测到 {time} 的本地草稿', { time: formatDateTime(draft.at, uiLang) })}
                {draft.etag && draft.etag !== etag ? t('（服务端版本已变化，保存时会进入冲突处理）') : ''}
              </span>
              <span className="sp" />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setTitle(draft.title);
                  setContent(draft.content);
                  setTags(draft.tags);
                  // 恢复草稿时回到草稿对应的服务端版本：若期间服务端已更新，
                  // 保存会带旧 ETag 触发 412 进入冲突面板，避免静默覆盖新版本。
                  setEtag(draft.etag);
                  setDirty(true);
                  setDraft(null);
                }}
              >
                {t('恢复')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  storageRemove(draftKey);
                  setDraft(null);
                }}
              >
                {t('丢弃')}
              </Button>
            </div>
          )}

          <div className="editor-title-bar">
            <input
              ref={titleInputRef}
              className="editor-title"
              value={displayTitle}
              aria-label={t('标题')}
              maxLength={120}
              readOnly={!titleEditable}
              placeholder={t('无标题文档')}
              onChange={(event) => {
                if (!titleEditable) return;
                changeTitle(event.target.value);
              }}
              onBlur={finishTitleEditing}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                finishTitleEditing();
                // 标题输完后光标落到正文末尾，接着写内容。
                window.requestAnimationFrame(() => {
                  const view = viewRef.current;
                  if (!view) return;
                  view.focus();
                  view.dispatch({ selection: { anchor: view.state.doc.length } });
                });
              }}
            />
            {canEdit && (
              <div className="editor-corner">
                {mode === 'preview' ? (
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => changeMode(initialMode(profile.editor_mode))}
                  >
                    <Pencil size={14} /> {t('编辑')}
                  </Button>
                ) : (
                  <Button type="button" variant="secondary" size="sm" onClick={() => setMode('preview')}>
                    <Eye size={14} /> {t('预览')}
                  </Button>
                )}
              </div>
            )}
          </div>

          {saveError && (
            <div className="banner error" style={{ margin: '12px 0', borderRadius: 'var(--r-sm)', border: 0 }}>
              <span>{saveError.message}</span>
              <span className="sp" />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={saving}
                onClick={() => void saveRef.current({ manual: true })}
              >
                {saving ? t('保存中…') : t('重试')}
              </Button>
            </div>
          )}

          <div className="editor-sticky" ref={toolbarRef}>
            <div className="editor-toolbar">
              {canEdit ? (
                mode === 'preview' ? (
                  <span className="badge info">{t('预览')}</span>
                ) : (
                  <div className="seg">
                    <button
                      type="button"
                      className={mode === 'wysiwyg' ? 'on' : ''}
                      onClick={() => setMode('wysiwyg')}
                    >
                      {t('所见即所得')}
                    </button>
                    <button type="button" className={mode === 'split' ? 'on' : ''} onClick={() => changeMode('split')}>
                      {t('分屏')}
                    </button>
                    <button type="button" className={mode === 'code' ? 'on' : ''} onClick={() => setMode('code')}>
                      {t('代码')}
                    </button>
                  </div>
                )
              ) : taskLocked ? (
                <span className="badge warn">{t('任务进行中 · 只读')}</span>
              ) : (
                <span className="badge warn">{t('只读共享 · 仅可阅读')}</span>
              )}
              <span className="sp" />
              <button
                type="button"
                className={`save-pill ${saveClass}`}
                onClick={() => {
                  if (!isLocalNew) setVersionOpen(true);
                }}
                title={isLocalNew ? undefined : t('版本历史')}
              >
                {saveError || saving || dirty ? <CloudUpload size={15} /> : <CloudCheck size={15} />}
                {saveState}
              </button>
              {!isLocalNew && (
                <Tooltip title={t('反向链接')} side="bottom">
                  <IconButton label={t('反向链接')} onClick={() => setBacklinksOpen(true)}>
                    <Network size={16} />
                  </IconButton>
                </Tooltip>
              )}
              {!isLocalNew && graphNote && (
                <Tooltip title={t('双链图谱')} side="bottom">
                  <IconButton
                    label={t('双链图谱')}
                    onClick={() => {
                      setBacklinksOpen(false);
                      setGraphInitialMode('local');
                      setGraphOpen(true);
                    }}
                  >
                    <Waypoints size={16} />
                  </IconButton>
                </Tooltip>
              )}
              {isOwner && !isLocalNew && (
                <>
                  <Tooltip title={t('分享链接')} side="bottom">
                    <IconButton label={t('分享链接')} disabled={taskLocked} onClick={() => setLinkOpen(true)}>
                      <Share2 size={16} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={t('共享给内部成员')} side="bottom">
                    <IconButton label={t('共享给内部成员')} disabled={taskLocked} onClick={() => setShareOpen(true)}>
                      <Users size={16} />
                    </IconButton>
                  </Tooltip>
                </>
              )}
              {!isLocalNew && (
                <Tooltip title={isOwner ? t('导出与图片') : t('共享内容不可导出')} side="bottom">
                  <span>
                    <Dropdown menu={moreMenu} trigger={['click']} placement="bottomRight">
                      <IconButton label={t('更多操作')} disabled={taskLocked}>
                        <Ellipsis size={17} />
                      </IconButton>
                    </Dropdown>
                  </span>
                </Tooltip>
              )}
              {isOwner && !isLocalNew && (
                <Tooltip title={t('删除')} side="bottom">
                  <IconButton label={t('删除笔记')} disabled={taskLocked} onClick={() => setConfirmDelete(true)}>
                    <Trash2 size={15} />
                  </IconButton>
                </Tooltip>
              )}
            </div>

            {showEdit && (
              <>
                <EditorToolbar
                  getView={() => viewRef.current}
                  onImage={pickImages}
                  onMindmap={() => openMindmap()}
                  onFile={() => setFileOpen(true)}
                  onEmbed={(kind) => setEmbedKind(kind)}
                />
                <input
                  ref={imagePickRef}
                  type="file"
                  multiple
                  hidden
                  accept={imageAccept()}
                  onChange={(event) => {
                    const files = event.target.files ? Array.from(event.target.files) : [];
                    if (files.length) void uploadDroppedImages(files);
                    event.target.value = '';
                  }}
                />
              </>
            )}
          </div>
          {statsOpen && <DocStats note={note} content={content} />}

          <div
            className={`editor-body${showEdit && showPreview ? ' split' : ''}`}
            onPasteCapture={(event) => {
              if (!canEdit) return;
              const files = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/') || isSvgFile(file));
              if (!files.length) return;
              event.preventDefault();
              void uploadDroppedImages(files);
            }}
            onDragOver={(event) => {
              if (canEdit && event.dataTransfer.types.includes('Files')) event.preventDefault();
            }}
            onDrop={(event) => {
              if (!canEdit || !event.dataTransfer.files.length) return;
              event.preventDefault();
              void uploadDroppedImages(Array.from(event.dataTransfer.files));
            }}
          >
            {showEdit && (
              <div ref={editorWrapRef} className={`md-cm${mode === 'wysiwyg' ? ' wysiwyg' : ''}`}>
                <CodeMirror
                  value={content}
                  height="100%"
                  theme="none"
                  basicSetup={editorBasicSetup}
                  extensions={editorExtensions}
                  onCreateEditor={handleCreateEditor}
                  onChange={handleEditorChange}
                />
              </div>
            )}
            {showPreview && (
              <div className="md-preview">
                <div
                  ref={previewRef}
                  onClick={(event) => {
                    const link = (event.target as HTMLElement).closest<HTMLElement>('[data-wiki-target]');
                    if (!link) return;
                    event.preventDefault();
                    openWikiLinkRef.current(link.dataset.wikiTarget ?? '');
                  }}
                />
                {!isLocalNew && (
                  <NoteBacklinksFooter notes={referencingNotes} onOpenNote={openGraphNote} />
                )}
              </div>
            )}
            {showEdit && (
              <FindPopover
                open={findOpen}
                view={viewRef.current}
                content={content}
                onClose={() => setFindOpen(false)}
              />
            )}
          </div>

          {!isLocalNew && !showPreview && (
            <NoteBacklinksFooter notes={referencingNotes} onOpenNote={openGraphNote} />
          )}

          {!canEdit && (
            <div className="editor-actions">
              <span className="caption">
                {taskLocked
                  ? t('笔记本任务进行中，当前笔记只读。')
                  : t('共享为只读，服务端会拒绝任何写操作。')}
              </span>
            </div>
          )}
        </div>
        </div>

        <NoteOutline
          headings={outlineHeadings}
          title={displayTitle.trim() || t('无标题文档')}
          lineCount={outlineLineCount}
          pinned={outlinePinned}
          onPinnedChange={setOutlinePinned}
          onJump={jumpToOutlineHeading}
          onJumpTop={jumpToNoteTop}
          toolbarRef={toolbarRef}
          mainRef={mainRef}
        />
      </div>

      {taskBusy && <TaskBusyOverlay job={taskBusy} message={t('笔记本任务进行中，当前笔记只读')} />}

      {activeImage && (
        <div
          className="md-image-actions"
          style={{ left: activeImage.left, top: activeImage.top }}
          role="toolbar"
          aria-label={t('图片操作')}
        >
          <Tooltip title={t('全屏预览')}>
            <button
              type="button"
              aria-label={t('全屏预览')}
              onClick={() => {
                openLightbox(activeImage.displaySrc, activeImage.alt);
                setActiveImage(null);
              }}
            >
              <Maximize2 size={15} />
            </button>
          </Tooltip>
          {isOwner && canEdit && (
            <Tooltip title={t('删除图片')}>
              <button
                type="button"
                aria-label={t('删除图片')}
                disabled={imageBusy}
                onClick={() => void deleteImageReference(activeImage.src, activeImage.assetId)}
              >
                <X size={15} />
              </button>
            </Tooltip>
          )}
        </div>
      )}

      {activeImage && canEdit && (
        <button
          type="button"
          className="md-image-resize"
          style={{ left: activeImage.right - 14, top: activeImage.bottom - 14 }}
          aria-label={t('拖拽调整大小')}
          title={t('拖拽调整大小')}
          onPointerDown={(event) => startPreviewImageResize(event, activeImage)}
        />
      )}

      <Modal
        open={lightbox !== null}
        title={lightbox?.alt || t('图片')}
        className="lightbox-modal"
        width="96vw"
        onClose={closeLightbox}
      >
        {lightbox && (
          <>
            <div className="image-lightbox-toolbar" role="toolbar" aria-label={t('缩放')}>
              <button
                type="button"
                aria-label={t('缩小')}
                title={t('缩小')}
                disabled={lightboxZoom <= LIGHTBOX_MIN_ZOOM}
                onClick={() => applyLightboxZoom(lightboxZoom - LIGHTBOX_ZOOM_STEP)}
              >
                <ZoomOut size={16} />
              </button>
              <button
                type="button"
                className="image-lightbox-zoom"
                aria-label={t('重置缩放')}
                title={t('重置缩放')}
                onClick={() => applyLightboxZoom(1)}
              >
                {Math.round(lightboxZoom * 100)}%
              </button>
              <button
                type="button"
                aria-label={t('放大')}
                title={t('放大')}
                disabled={lightboxZoom >= LIGHTBOX_MAX_ZOOM}
                onClick={() => applyLightboxZoom(lightboxZoom + LIGHTBOX_ZOOM_STEP)}
              >
                <ZoomIn size={16} />
              </button>
            </div>
            <div
              className={`image-lightbox-viewport${lightboxZoom > 1 ? ' is-zoomed' : ''}${lightboxDragging ? ' is-dragging' : ''}`}
              ref={attachLightboxViewport}
              onPointerDown={startLightboxDrag}
              onPointerMove={moveLightboxDrag}
              onPointerUp={endLightboxDrag}
              onPointerCancel={endLightboxDrag}
            >
              <img
                className="image-lightbox"
                src={lightbox.src}
                alt={lightbox.alt}
                draggable={false}
                style={{ width: `${lightboxZoom * 100}%`, height: `${lightboxZoom * 100}%` }}
              />
            </div>
          </>
        )}
      </Modal>

      <ConflictPanel
        open={!!conflict}
        server={conflict}
        mine={{ title, content }}
        busy={saving}
        onApply={(merged) => void applyMerged(merged)}
        onOverwrite={() => void overwriteServer()}
        onDiscard={discardMine}
      />

      <PublicShareDialog
        open={linkOpen}
        noteId={noteId}
        title={displayTitle}
        shareLink={note.share_link ?? null}
        onClose={() => setLinkOpen(false)}
        onChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ['note', noteId] });
          void queryClient.invalidateQueries({ queryKey: ['notes'] });
        }}
      />

      <ShareDrawer
        open={shareOpen}
        target={{ type: 'note', noteId, title: displayTitle }}
        onClose={() => setShareOpen(false)}
      />

      <VersionDrawer
        open={versionOpen}
        noteId={noteId}
        canEdit={canEdit}
        isOwner={isOwner}
        currentContent={content}
        beforeRollback={async () => {
          // 自动保存可能在途；先等它结束，再确认是否仍有脏内容需要补存。
          if (savingRef.current) {
            const pending = saveInFlightRef.current;
            if (!pending || !(await pending)) return false;
          }
          if (!dirtyRef.current) return true;
          return saveRef.current({ manual: true });
        }}
        onRestored={(nextContent, nextEtag) => {
          setContent(nextContent);
          setEtag(nextEtag);
          setVersion((prev) => prev + 1);
          setDirty(false);
          setDraft(null);
          storageRemove(draftKey);
        }}
        onClose={() => setVersionOpen(false)}
      />

      <ImageDrawer
        open={imageOpen}
        noteId={noteId}
        canEdit={canEdit}
        isOwner={isOwner}
        onInsert={insertImages}
        onClose={() => setImageOpen(false)}
      />

      <BacklinksDrawer
        open={backlinksOpen}
        note={graphNote}
        notes={graphNotes}
        loading={graphQuery.isLoading}
        onOpenNote={(id) => {
          setBacklinksOpen(false);
          openGraphNote(id);
        }}
        onOpenGraph={() => {
          setBacklinksOpen(false);
          if (!graphNote) return;
          setGraphInitialMode('notebook');
          setGraphOpen(true);
        }}
        onOpenLocalGraph={() => {
          setBacklinksOpen(false);
          if (!graphNote) return;
          setGraphInitialMode('local');
          setGraphOpen(true);
        }}
        onClose={() => setBacklinksOpen(false)}
      />

      {graphOpen && graphNote && (
        <GraphOverlay
          noteId={noteId}
          categoryPath={currentCategory}
          initialMode={graphInitialMode}
          onClose={() => setGraphOpen(false)}
        />
      )}

      <FileDrawer
        open={fileOpen}
        canEdit={canEdit}
        onInsert={(file) => {
          const view = viewRef.current;
          if (view) insertFileLink(view, file.filename, `/files/${file.file_id}`);
          setFileOpen(false);
        }}
        onEmbed={(file) => {
          const block = buildMediaEmbedForFile(file);
          const view = viewRef.current;
          if (block && view) insertBlock(view, block);
          setFileOpen(false);
        }}
        onClose={() => setFileOpen(false)}
      />

      <EmbedDialog
        open={embedKind !== null}
        kind={embedKind ?? 'iframe'}
        onInsert={(markdown) => {
          const view = viewRef.current;
          if (view) insertBlock(view, markdown);
          setEmbedKind(null);
        }}
        onClose={() => setEmbedKind(null)}
      />

      <MindMapModal
        open={mindMapOpen}
        initialDoc={mindMapEdit?.doc ?? null}
        onClose={closeMindmap}
        onInsert={insertMindmap}
      />

      <TransferNoteModal
        open={transferMode !== null}
        mode={transferMode ?? 'move'}
        note={note}
        onClose={() => {
          setTransferMode(null);
          void queryClient.invalidateQueries({ queryKey: ['note', noteId] });
        }}
      />

      <ConfirmDialog
        open={exportConfirm}
        title={t('导出 Markdown')}
        body={t('将把「{title}」导出为 Markdown 文件，是否继续？', { title: displayTitle })}
        confirmText={t('导出')}
        danger={false}
        onClose={() => setExportConfirm(false)}
        onConfirm={() => {
          setExportConfirm(false);
          exportMarkdown();
        }}
      />

      <ConfirmDialog
        open={pdfConfirm}
        title={t('导出 PDF')}
        body={t('将把「{title}」导出为 PDF 文件，是否继续？', { title: displayTitle })}
        confirmText={t('导出')}
        danger={false}
        onClose={() => setPdfConfirm(false)}
        onConfirm={() => {
          setPdfConfirm(false);
          void exportPdf();
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        title={t('删除笔记')}
        body={t('「{title}」会移入回收站，14 天后自动清理。共享给其他成员的内容也会同步失效。', { title: displayTitle })}
        confirmText={t('删除')}
        busy={deleting}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void deleteNote()}
      />
    </>
  );
}

function initialMode(mode: EditorMode): ViewMode {
  // 后端枚举：wysiwyg / ir / sv 对应所见即所得、代码、分屏。
  if (mode === 'sv') return 'split';
  if (mode === 'ir') return 'code';
  return 'wysiwyg';
}
