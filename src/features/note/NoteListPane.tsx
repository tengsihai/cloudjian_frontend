import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button, Dropdown, IconButton, Tooltip } from '../../ui';
import { Input } from 'vitrea-ui/form';
import type { MenuProps } from '../../ui';
import { ArrowUpDown, SquareCheck, CloudDownload, Ellipsis, NotebookPen, X } from 'lucide-react';
import { api } from '../../lib/api';
import { canNavigate, requestNewNote } from '../../lib/events';
import { downloadUrl, formatDateTime } from '../../lib/format';
import { baseName } from '../../lib/paths';
import { fetchAllIncomingShares } from '../../lib/queries';
import { warmNoteOpen } from '../../lib/notePrefetch';
import { storageGet, storageSet } from '../../lib/storage';
import type { DirItem, NoteSummary } from '../../lib/types';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { NOTEBOOK_SCOPE_JOB_TYPES, useTaskBusy, useTaskCenter } from '../../app/TaskCenter';
import { errorText, useToast } from '../../app/ToastContext';
import { TaskBusyOverlay } from '../../components/TaskBusyOverlay';
import { ConfirmDialog, Modal } from '../../components/Overlays';
import { MenuLabel } from '../../components/MenuLabel';
import { TransferNoteModal } from './TransferNoteModal';

type NoteSortKey = 'name' | 'created' | 'updated';
type SortDir = 'asc' | 'desc';

const SORT_KEY = 'cloudjian.sort.notes';
const SORT_DIR_KEY = 'cloudjian.sort.notes.dir';

function readSort(): { sort: NoteSortKey; sortDir: SortDir } {
  const sort = storageGet(SORT_KEY);
  const dir = storageGet(SORT_DIR_KEY);
  return {
    sort: sort === 'name' || sort === 'created' ? sort : 'updated',
    sortDir: dir === 'asc' ? 'asc' : 'desc',
  };
}

function apiSort(sort: NoteSortKey): 'title' | 'created' | 'updated' {
  return sort === 'name' ? 'title' : sort;
}

/** 三栏中的中栏：当前笔记本下的笔记列表（只显示标题与时间，不展示正文摘要）。 */
export function NoteListPane({
  scope,
  dir,
  shareId,
  activeNoteId,
}: {
  scope: 'mine' | 'shared';
  dir: string;
  shareId: string;
  activeNoteId: string | null;
}) {
  const navigate = useNavigate();
  const { uiLang } = usePreferences();
  const { t } = useI18n();
  const { toast } = useToast();
  const { track } = useTaskCenter();
  const queryClient = useQueryClient();
  const busyScope = scope === 'mine' ? dir : '';
  const taskBusy = useTaskBusy({ path: busyScope, types: NOTEBOOK_SCOPE_JOB_TYPES });
  const notebookBusy = scope === 'mine' ? taskBusy : null;
  const taskExportBusy = useTaskBusy({ path: busyScope, types: ['export_dir'] });
  const exportBusy = scope === 'mine' ? taskExportBusy : null;
  const [sortState, setSortState] = useState(readSort);
  const { sort, sortDir } = sortState;
  const [transfer, setTransfer] = useState<{ mode: 'move' | 'copy'; note: NoteSummary } | null>(null);
  const [renameTarget, setRenameTarget] = useState<NoteSummary | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<NoteSummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exportingSelected, setExportingSelected] = useState(false);
  const [exportRequest, setExportRequest] = useState<
    | { kind: 'note'; note: NoteSummary }
    | { kind: 'note-pdf'; note: NoteSummary }
    | { kind: 'selected' }
    | { kind: 'notebook' }
    | null
  >(null);

  useEffect(() => {
    setSelecting(false);
    setSelectedIds([]);
  }, [scope, dir, shareId]);

  const apiSortValue = apiSort(sort);
  // sort=title 时按 FE01 约定带 locale=ui_lang（服务端定序不依赖 locale，保留兼容）。
  const locale = apiSortValue === 'title' ? uiLang : undefined;
  const notes = useInfiniteQuery({
    queryKey: ['notes', 'pane', 'mine', dir, sort, sortDir, uiLang],
    queryFn: ({ pageParam, signal }) =>
      api.getNotes(
        {
          category_path: dir,
          sort: apiSortValue,
          sort_dir: sortDir,
          locale,
          page: pageParam,
          page_size: 100,
        },
        { signal },
      ),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.has_more && last.items.length > 0 ? last.page + 1 : undefined),
    enabled: scope === 'mine',
  });

  const sharedDirs = useQuery({
    queryKey: ['dirs', 'pane', 'shared', shareId, dir, sort, sortDir],
    queryFn: ({ signal }) =>
      api.getDirs(
        {
          scope: 'shared',
          share_id: shareId,
          path: dir,
          depth: 1,
          sort,
          sort_dir: sortDir,
        },
        { signal },
      ),
    enabled: scope === 'shared' && !!shareId && !!dir,
  });

  const mineItems = useMemo(() => {
    const seen = new Set<string>();
    const result: NoteSummary[] = [];
    for (const page of notes.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.note_id)) continue;
        seen.add(item.note_id);
        result.push(item);
      }
    }
    return result;
  }, [notes.data]);

  const sharedItems = useMemo<NoteSummary[]>(
    () =>
      (sharedDirs.data?.items ?? [])
        .filter((item): item is DirItem & { note_id: string } => item.type === 'note' && !!item.note_id)
        .map((item) => ({
          note_id: item.note_id,
          title: item.title ?? '',
          slug: item.name.replace(/\.md$/, ''),
          category_path: dir,
          relative_path: item.relative_path ?? null,
          share_root_name: item.share_root_name ?? null,
          share_id: item.share_id ?? shareId,
          level: item.level,
          tags: [],
          created_at: item.created_at,
          updated_at: item.updated_at,
          version: 0,
          owner_name: item.owner_name,
        })),
    [sharedDirs.data, dir, shareId],
  );

  const items = scope === 'shared' ? sharedItems : mineItems;
  const listLoading = scope === 'shared' ? sharedDirs.isLoading : notes.isLoading;
  const listError =
    scope === 'shared'
      ? sharedDirs.isError && !sharedDirs.data
      : notes.isError && !notes.data;
  const listErrorValue = scope === 'shared' ? sharedDirs.error : notes.error;

  const shares = useQuery({
    queryKey: ['shares', 'incoming', 'all'],
    queryFn: ({ signal }) => fetchAllIncomingShares({ signal }),
    enabled: scope === 'shared' && !!shareId,
  });
  const currentShare = shares.data?.find((item) => item.share_id === shareId);
  const sharedLevel = currentShare?.level ?? items.find((item) => item.level !== 'owner')?.level ?? null;
  const canCreateNote = scope === 'mine' || sharedLevel === 'edit';

  function changeSort(key: NoteSortKey, direction: SortDir) {
    storageSet(SORT_KEY, key);
    storageSet(SORT_DIR_KEY, direction);
    setSortState({ sort: key, sortDir: direction });
  }

  const sortMenu: MenuProps = {
    items: [
      { key: 'name:asc', label: <MenuLabel active={sort === 'name' && sortDir === 'asc'}>{t('名称：A → Z')}</MenuLabel> },
      { key: 'name:desc', label: <MenuLabel active={sort === 'name' && sortDir === 'desc'}>{t('名称：Z → A')}</MenuLabel> },
      { type: 'divider' },
      {
        key: 'created:desc',
        label: <MenuLabel active={sort === 'created' && sortDir === 'desc'}>{t('创建时间：新 → 旧')}</MenuLabel>,
      },
      {
        key: 'created:asc',
        label: <MenuLabel active={sort === 'created' && sortDir === 'asc'}>{t('创建时间：旧 → 新')}</MenuLabel>,
      },
      {
        key: 'updated:desc',
        label: <MenuLabel active={sort === 'updated' && sortDir === 'desc'}>{t('更新时间：新 → 旧')}</MenuLabel>,
      },
      {
        key: 'updated:asc',
        label: <MenuLabel active={sort === 'updated' && sortDir === 'asc'}>{t('更新时间：旧 → 新')}</MenuLabel>,
      },
    ],
    onClick: ({ key }) => {
      const [nextSort, nextDir] = key.split(':') as [NoteSortKey, SortDir];
      changeSort(nextSort, nextDir);
    },
  };

  function open(noteId: string) {
    if (!canNavigate()) return;
    const query = new URLSearchParams();
    if (scope === 'shared') {
      if (shareId) query.set('share', shareId);
      query.set('dir', dir);
      navigate(`/shared/${noteId}?${query.toString()}`);
      return;
    }
    navigate(`/notes/${noteId}?dir=${encodeURIComponent(dir)}`);
  }

  function startRename(note: NoteSummary) {
    setRenameDraft(note.title?.trim() || t('无标题文档'));
    setRenameTarget(note);
  }

  async function submitRename() {
    if (!renameTarget || renameBusy || notebookBusy) return;
    const title = renameDraft.trim();
    if (!title) {
      toast(t('标题不能为空'), 'error');
      return;
    }
    setRenameBusy(true);
    try {
      const detail = await api.getNote(renameTarget.note_id);
      await api.saveNote(renameTarget.note_id, {
        title,
        content: detail.content,
        tags: detail.tags,
        etag: detail.etag,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notes'] }),
        queryClient.invalidateQueries({ queryKey: ['note', renameTarget.note_id] }),
        queryClient.invalidateQueries({ queryKey: ['dirs'] }),
        queryClient.invalidateQueries({ queryKey: ['graph'] }),
      ]);
      toast(t('已重命名'));
      setRenameTarget(null);
    } catch (err) {
      toast(t('重命名失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setRenameBusy(false);
    }
  }

  async function removeNote() {
    if (!deleteTarget || deleteBusy || notebookBusy) return;
    setDeleteBusy(true);
    try {
      await api.deleteNote(deleteTarget.note_id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notes'] }),
        queryClient.invalidateQueries({ queryKey: ['dirs'] }),
        queryClient.invalidateQueries({ queryKey: ['trash'] }),
        queryClient.invalidateQueries({ queryKey: ['graph'] }),
      ]);
      toast(t('笔记已移入回收站'));
      if (activeNoteId === deleteTarget.note_id) {
        const query = new URLSearchParams();
        if (scope === 'shared') {
          if (shareId) query.set('share', shareId);
          query.set('dir', dir);
          navigate(`/shared?${query.toString()}`);
        } else {
          navigate(`/notes?dir=${encodeURIComponent(dir)}`);
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setDeleteBusy(false);
    }
  }

  function exportNote(note: NoteSummary) {
    if (notebookBusy) return;
    void api
      .createExport({ note_id: note.note_id })
      .then((result) => {
        if (result.download_url) downloadUrl(result.download_url);
        else toast(t('导出任务已开始'), 'info');
      })
      .catch((err) => toast(t('导出失败：{msg}', { msg: errorText(err) }), 'error'));
  }

  async function exportNotePdf(note: NoteSummary) {
    if (notebookBusy) return;
    try {
      const result = await api.createExport({ note_id: note.note_id, format: 'pdf' });
      if (result.job_id) {
        track(result.job_id, {
          type: 'export_pdf',
          target: note.title || t('无标题文档'),
          noteIds: [note.note_id],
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
            const retried = await api.createExport({ note_id: note.note_id, format: 'pdf' });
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

  function enterSelecting() {
    if (notebookBusy) return;
    setSelecting(true);
    setSelectedIds([]);
  }

  function exitSelecting() {
    setSelecting(false);
    setSelectedIds([]);
  }

  function toggleSelected(noteId: string) {
    setSelectedIds((prev) =>
      prev.includes(noteId) ? prev.filter((id) => id !== noteId) : [...prev, noteId],
    );
  }

  const allSelected = items.length > 0 && items.every((item) => selectedIds.includes(item.note_id));

  function toggleSelectAll() {
    setSelectedIds(allSelected ? [] : items.map((item) => item.note_id));
  }

  async function exportSelected() {
    if (!selectedIds.length || exportingSelected || notebookBusy) return;
    const ids = [...selectedIds];
    const count = ids.length;
    setExportingSelected(true);
    try {
      const result = await api.createExport({ note_ids: ids });
      if (result.job_id) {
        track(result.job_id, {
          type: 'export_dir',
          target: t('{count} 篇', { count }),
          noteIds: ids,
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
            const retried = await api.createExport({ note_ids: ids });
            return retried.job_id;
          },
        });
        toast(t('已开始导出 {count} 篇笔记', { count }));
        exitSelecting();
      } else if (result.download_url) {
        downloadUrl(result.download_url);
        exitSelecting();
      }
    } catch (err) {
      toast(t('导出失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setExportingSelected(false);
    }
  }

  async function exportNotebook() {
    if (exporting || notebookBusy || exportBusy) return;
    const dirPath = dir;
    const targetName = baseName(dirPath) || t('笔记本');
    setExporting(true);
    try {
      const result = await api.createExport({ category_path: dirPath, recursive: true });
      if (result.job_id) {
        track(result.job_id, {
          type: 'export_dir',
          target: targetName,
          paths: [dirPath],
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
            const retried = await api.createExport({ category_path: dirPath, recursive: true });
            return retried.job_id;
          },
        });
        toast(t('已开始导出笔记本'));
      } else if (result.download_url) {
        downloadUrl(result.download_url);
      }
    } catch (err) {
      toast(t('导出失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setExporting(false);
    }
  }

  function confirmExport() {
    const request = exportRequest;
    setExportRequest(null);
    if (!request) return;
    if (request.kind === 'note') exportNote(request.note);
    else if (request.kind === 'note-pdf') void exportNotePdf(request.note);
    else if (request.kind === 'selected') void exportSelected();
    else void exportNotebook();
  }

  return (
    <div className={`note-list-pane${notebookBusy ? ' task-locked' : ''}`}>
      {notebookBusy && (
        <TaskBusyOverlay job={notebookBusy} message={t('笔记本任务进行中，当前笔记本及笔记只读')} />
      )}
      <div className="note-list-head">
        <div className="note-list-title">
          <b>{baseName(dir) || t('共享笔记本')}</b>
        </div>
        <span className="sp" />
        <Tooltip title={t('笔记排序')}>
          <span>
            <Dropdown menu={sortMenu} trigger={['click']} placement="bottomRight">
              <IconButton label={t('笔记排序')}>
                <ArrowUpDown size={15} />
              </IconButton>
            </Dropdown>
          </span>
        </Tooltip>
        {scope === 'mine' && items.length > 0 && (
          <Tooltip
            title={
              notebookBusy && !selecting
                ? t('笔记本任务进行中，当前笔记本及笔记只读')
                : selecting
                  ? t('取消选择')
                  : t('导出笔记')
            }
          >
            <IconButton
              label={selecting ? t('取消选择') : t('导出笔记')}
              className={selecting ? 'on' : undefined}
              disabled={!!notebookBusy && !selecting}
              onClick={() => (selecting ? exitSelecting() : enterSelecting())}
            >
              <SquareCheck size={15} />
            </IconButton>
          </Tooltip>
        )}
        {scope === 'mine' && (
          <Tooltip
            title={
              notebookBusy
                ? t('笔记本任务进行中，当前笔记本只读')
                : exportBusy
                  ? t('正在导出…')
                  : t('导出笔记本')
            }
          >
            <IconButton
              label={t('导出笔记本')}
              disabled={exporting || selecting || !!notebookBusy || !!exportBusy}
              onClick={() => {
                if (!notebookBusy && !exportBusy) setExportRequest({ kind: 'notebook' });
              }}
            >
              <CloudDownload size={15} />
            </IconButton>
          </Tooltip>
        )}
        {canCreateNote && (
          <Tooltip title={notebookBusy ? t('笔记本任务进行中，暂不可新建') : t('在当前笔记本新建笔记')}>
            <IconButton
              label={t('在当前笔记本新建笔记')}
              disabled={!!notebookBusy}
              onClick={() => {
                if (!notebookBusy) requestNewNote({ dir, shareId: scope === 'shared' ? shareId : undefined });
              }}
            >
              <NotebookPen size={15} />
            </IconButton>
          </Tooltip>
        )}
      </div>

      {selecting && (
        <div className="note-select-bar">
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!selectedIds.length || exportingSelected || !!notebookBusy}
            onClick={() => {
              if (!notebookBusy) setExportRequest({ kind: 'selected' });
            }}
          >
            <CloudDownload size={15} />{' '}
            {exportingSelected ? t('导出中…') : `${t('导出所选')} (${selectedIds.length})`}
          </Button>
          <span className="sp" />
          <Button type="button" variant="ghost" size="sm" disabled={!!notebookBusy} onClick={toggleSelectAll}>
            {allSelected ? t('取消全选') : t('全选')}
          </Button>
          <Tooltip title={t('取消选择')}>
            <IconButton
              label={t('取消选择')}
              className="note-select-close"
              onClick={exitSelecting}
            >
              <X size={15} />
            </IconButton>
          </Tooltip>
        </div>
      )}

      <div className="note-list-body">
        {listLoading ? (
          <div style={{ padding: 12 }}>
            <div className="skeleton" style={{ width: '80%', height: 16 }} />
            <div className="skeleton" style={{ width: '60%', height: 16, marginTop: 8 }} />
          </div>
        ) : listError ? (
          <p className="caption" style={{ padding: 12 }}>{errorText(listErrorValue)}</p>
        ) : items.length === 0 ? (
          <p className="caption" style={{ padding: 12 }}>{t('这个笔记本还没有笔记')}</p>
        ) : (
          <>
          {items.map((item) => (
            <div
              key={item.note_id}
              role="button"
              tabIndex={0}
              aria-pressed={selecting ? selectedIds.includes(item.note_id) : undefined}
              className={`note-row lq-interactive${activeNoteId === item.note_id ? ' on' : ''}${
                selecting ? ' selecting' : ''
              }${selecting && selectedIds.includes(item.note_id) ? ' selected' : ''}`}
              onClick={() => (selecting ? toggleSelected(item.note_id) : open(item.note_id))}
              onPointerEnter={() => {
                if (!selecting) warmNoteOpen(queryClient, item.note_id);
              }}
              onPointerDown={() => {
                if (!selecting) warmNoteOpen(queryClient, item.note_id);
              }}
              onFocus={() => {
                if (!selecting) warmNoteOpen(queryClient, item.note_id);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  if (selecting) toggleSelected(item.note_id);
                  else open(item.note_id);
                }
              }}
            >
              {selecting && (
                <input
                  type="checkbox"
                  className="note-check"
                  checked={selectedIds.includes(item.note_id)}
                  readOnly
                  tabIndex={-1}
                  aria-label={item.title || t('未命名笔记')}
                />
              )}
              <span className="t">{item.title || t('未命名笔记')}</span>
              <span className="m">
                <span>{formatDateTime(item.updated_at, uiLang)}</span>
                {item.level !== 'owner' && item.owner_name && <span>· {item.owner_name}</span>}
                {!selecting && item.level === 'owner' && (
                  <Dropdown
                    trigger={['click']}
                    placement="bottomRight"
                    menu={{
                      items: [
                        { key: 'rename', label: t('重命名'), disabled: !!notebookBusy },
                        { key: 'export', label: t('导出 Markdown'), disabled: !!notebookBusy },
                        { key: 'export-pdf', label: t('导出 PDF'), disabled: !!notebookBusy },
                        { type: 'divider' as const },
                        { key: 'move', label: t('移动到其他笔记本'), disabled: !!notebookBusy },
                        { key: 'copy', label: t('复制到其他笔记本'), disabled: !!notebookBusy },
                        { type: 'divider' as const },
                        { key: 'delete', label: t('删除'), danger: true, disabled: !!notebookBusy },
                      ],
                      onClick: ({ key, domEvent }) => {
                        domEvent.stopPropagation();
                        if (notebookBusy) return;
                        if (key === 'rename') startRename(item);
                        else if (key === 'export') setExportRequest({ kind: 'note', note: item });
                        else if (key === 'export-pdf') setExportRequest({ kind: 'note-pdf', note: item });
                        else if (key === 'delete') setDeleteTarget(item);
                        else setTransfer({ mode: key === 'move' ? 'move' : 'copy', note: item });
                      },
                    }}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="note-row-more !h-6 !w-6 !p-0"
                      aria-label={t('更多操作')}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Ellipsis size={15} />
                    </Button>
                  </Dropdown>
                )}
              </span>
            </div>
          ))}
          {scope === 'mine' && notes.hasNextPage && (
            <div className="note-list-more">
              {notes.isFetchNextPageError && (
                <p className="caption">{errorText(notes.error)}</p>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={notes.isFetchingNextPage}
                onClick={() => void notes.fetchNextPage()}
              >
                {notes.isFetchingNextPage ? t('加载中…') : t('加载更多')}
              </Button>
            </div>
          )}
          </>
        )}
      </div>

      <TransferNoteModal
        open={transfer !== null}
        mode={transfer?.mode ?? 'move'}
        note={transfer?.note ?? null}
        onClose={() => setTransfer(null)}
      />

      <Modal
        open={renameTarget !== null}
        title={t('重命名笔记')}
        width={420}
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setRenameTarget(null)} disabled={renameBusy}>
              {t('取消')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={renameBusy || !renameDraft.trim()}
              onClick={() => void submitRename()}
            >
              {renameBusy ? t('保存中…') : t('保存')}
            </Button>
          </>
        }
      >
        <label className="label" htmlFor="rename-note-title">{t('标题')}</label>
        <Input
          id="rename-note-title"
          className="w-full"
          autoFocus
          value={renameDraft}
          maxLength={120}
          onChange={(event) => setRenameDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submitRename();
          }}
        />
      </Modal>

      <ConfirmDialog
        open={exportRequest !== null}
        title={exportRequest?.kind === 'note-pdf' ? t('导出 PDF') : t('导出')}
        body={
          exportRequest?.kind === 'note-pdf'
            ? t('将把「{title}」导出为 PDF 文件，是否继续？', {
                title: exportRequest.note.title || t('无标题文档'),
              })
            : t('确定要导出吗？')
        }
        confirmText={t('导出')}
        danger={false}
        onConfirm={confirmExport}
        onClose={() => setExportRequest(null)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t('删除笔记')}
        body={t('「{title}」会移入回收站，14 天后自动清理。', {
          title: deleteTarget?.title || t('无标题文档'),
        })}
        confirmText={t('删除')}
        busy={deleteBusy}
        onConfirm={() => void removeNote()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
