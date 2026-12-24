import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChartColumn, ChevronLeft, ChevronsUpDown, CloudDownload, FileText, Notebook, Search, Share2, Trash2 } from 'lucide-react';
import { Input } from 'vitrea-ui/form';
import { Button } from '../ui';
import { api } from '../lib/api';
import { downloadUrl, formatDateTime } from '../lib/format';
import type { DirItem, ShareItem, TrashItem, TrashPage } from '../lib/types';
import { usePreferences } from '../app/PreferencesContext';
import { useAuth } from '../app/AuthContext';
import { useI18n } from '../app/useI18n';
import { NOTEBOOK_SCOPE_JOB_TYPES, TRASH_JOB_TYPES, useTaskBusy, useTaskCenter } from '../app/TaskCenter';
import { errorText, useToast } from '../app/ToastContext';
import { isJobConflictError } from '../lib/jobs';
import { ApiError } from '../lib/errors';
import { fetchAllShares } from '../lib/queries';
import { throwIfAborted } from '../lib/http';
import { clearDirCache } from '../lib/dirCache';
import type { ApiOptions } from '../lib/types';
import { EmptyState } from '../components/EmptyState';
import { TaskBusyOverlay, TaskInlineProgress } from '../components/TaskBusyOverlay';
import { ConfirmDialog } from '../components/Overlays';
import { ShareDrawer } from '../features/note/ShareDrawer';
import { NotebookStatsPanel } from '../features/notebook/NotebookStatsPanel';

type Tab = 'info' | 'stats' | 'share' | 'export' | 'trash' | 'delete';
type TrashSortKey = 'name' | 'deleted_at';

const ICON_PRESETS = ['📁', '📘', '📗', '📙', '🗂️', '📌', '⭐', '🧭', '💼', '🧪', '🎨', '🏷️'];

function isRelatedDir(dirPath: string, rootPath: string): boolean {
  return (
    dirPath === rootPath ||
    dirPath.startsWith(`${rootPath}/`) ||
    rootPath.startsWith(`${dirPath}/`)
  );
}

/**
 * 拉取本笔记本的回收站条目：从回收站根每层最多拉 3 层，更深且有子项的目录按自身 path 逐级加载，
 * 最后过滤出该笔记本路径下的条目。
 * 不直接请求 GET /trash?path=<本笔记本>：回收站里没有该路径时后端按契约返回
 * 404 TRASH_PATH_NOT_FOUND（不返回空数组顶替），而管理页空回收站应展示空态。
 */
export async function fetchTrashTree(rootPath: string, options?: ApiOptions): Promise<TrashPage> {
  const collected = new Map<string, TrashItem>();
  const visited = new Set<string>();
  let total = 0;

  async function visit(path: string) {
    if (visited.has(path)) return;
    throwIfAborted(options?.signal);
    visited.add(path);
    let page: TrashPage;
    try {
      page = await api.getTrash({ path: path || undefined, depth: 3 }, options);
    } catch (error) {
      // 展开子目录期间条目被恢复/彻底删除，该子树已不存在；跳过继续展开其他目录。
      if (path && error instanceof ApiError && error.status === 404) return;
      throw error;
    }
    total = Math.max(total, page.total);
    for (const item of page.items) {
      collected.set(`${item.type}:${item.path}`, item);
    }
    const deeperDirs = page.items.filter((item) => {
      if (item.type !== 'dir' || !item.has_children) return false;
      if (rootPath && !isRelatedDir(item.path, rootPath)) return false;
      const relative = path ? item.path.slice(path.length + 1) : item.path;
      return relative.split('/').filter(Boolean).length >= 3;
    });
    for (const dir of deeperDirs) {
      await visit(dir.path);
    }
  }

  await visit('');
  const prefix = rootPath ? `${rootPath}/` : '';
  const items = [...collected.values()].filter((item) => !prefix || item.path.startsWith(prefix));
  return { items, total };
}

export function NotebookManagePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const { uiLang } = usePreferences();
  const { session } = useAuth();
  const userUuid = session?.user.user_uuid ?? 'anonymous';
  const { toast } = useToast();
  const { jobs, track } = useTaskCenter();
  const queryClient = useQueryClient();
  const path = params.get('path') ?? '';
  const [tab, setTab] = useState<Tab>('info');
  const notebookBusy = useTaskBusy({ path, types: NOTEBOOK_SCOPE_JOB_TYPES });
  const trashBusy = useTaskBusy({ types: TRASH_JOB_TYPES });
  const exportBusy = useTaskBusy({ path, types: ['export_dir'] });
  const notebookLocked = Boolean(notebookBusy);
  const trashLocked = Boolean(trashBusy);
  const exportLocked = Boolean(exportBusy);

  // get-dirs 的 depth 只接受 1/2/3；深度 ≥4 的既有嵌套目录需从父目录按 depth=1 查回元数据，
  // 否则图标回退默认值，保存时会覆盖真实图标。
  const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const dirs = useQuery({
    queryKey: ['dirs', 'mine', 'manage', parentPath],
    queryFn: ({ signal }) => api.getDirs({ scope: 'mine', path: parentPath, depth: 1 }, { signal }),
    enabled: !!path,
  });
  const dir: DirItem | null = useMemo(
    () => (dirs.data?.items ?? []).find((item) => item.type === 'dir' && item.path === path) ?? null,
    [dirs.data, path],
  );
  const name = dir?.name ?? path.split('/').pop() ?? '';
  const [draftName, setDraftName] = useState(name);
  const [icon, setIcon] = useState<string | null>(dir?.icon ?? null);
  const [saving, setSaving] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [exportConfirming, setExportConfirming] = useState(false);
  const [deleteConfirming, setDeleteConfirming] = useState(false);
  const [deleteTyped, setDeleteTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [leaveConfirming, setLeaveConfirming] = useState(false);

  useEffect(() => {
    setDraftName(name);
    setIcon(dir?.icon ?? null);
  }, [name, dir?.icon]);

  const shares = useQuery({
    queryKey: ['shares', 'manage', path],
    queryFn: ({ signal }) =>
      fetchAllShares({ scope: 'outgoing', target_type: 'dir', target_dir: path }, { signal }),
    enabled: tab === 'share',
  });
  const dirShares: ShareItem[] = shares.data ?? [];

  const trash = useQuery({
    queryKey: ['trash', 'manage', path],
    queryFn: ({ signal }) => fetchTrashTree(path, { signal }),
    enabled: tab === 'trash',
  });
  const [purgeTarget, setPurgeTarget] = useState<TrashItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [trashQuery, setTrashQuery] = useState('');
  const [trashSort, setTrashSort] = useState<{ key: TrashSortKey; dir: 'asc' | 'desc' } | null>(null);

  const trashItems = useMemo(() => {
    // 搜索只在本笔记本的回收站笔记内生效。
    const scoped = (trash.data?.items ?? []).filter(
      (item) => item.type === 'note' && (item.path === path || item.path.startsWith(`${path}/`)),
    );
    const keyword = trashQuery.trim().toLocaleLowerCase();
    const filtered = keyword
      ? scoped.filter(
          (item) =>
            item.name.toLocaleLowerCase().includes(keyword) ||
            item.path.toLocaleLowerCase().includes(keyword),
        )
      : scoped;
    if (!trashSort) return filtered;
    const direction = trashSort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (trashSort.key === 'deleted_at') return (a.deleted_at - b.deleted_at) * direction;
      return a.name.localeCompare(b.name, uiLang) * direction;
    });
  }, [trash.data, path, trashQuery, trashSort, uiLang]);

  function isItemDeleting(item: TrashItem) {
    const noteId = item.note_id;
    if (!noteId) return false;
    return jobs.some(
      (job) =>
        job.status === 'running' &&
        (job.type === 'purge_note' || job.type === 'purge_notes' || job.type === 'purge_dir') &&
        Boolean(job.noteIds?.includes(noteId)),
    );
  }

  function cycleTrashSort(key: TrashSortKey) {
    setTrashSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  }

  function trashSortMark(key: TrashSortKey) {
    if (trashSort?.key !== key) return <ChevronsUpDown size={12} />;
    return trashSort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />;
  }

  function infoDirty() {
    return draftName.trim() !== name || (icon ?? null) !== (dir?.icon ?? null);
  }

  function goBack() {
    if (tab === 'info' && infoDirty()) {
      setLeaveConfirming(true);
      return;
    }
    navigate(`/notes?dir=${encodeURIComponent(path)}`);
  }

  function refreshAll() {
    clearDirCache(userUuid);
    void queryClient.invalidateQueries({ queryKey: ['dirs'] });
    void queryClient.invalidateQueries({ queryKey: ['notes'] });
    void queryClient.invalidateQueries({ queryKey: ['trash'] });
    void queryClient.invalidateQueries({ queryKey: ['shares'] });
    void queryClient.invalidateQueries({ queryKey: ['graph'] });
  }

  async function saveInfo() {
    if (notebookBusy) return;
    const nextName = draftName.trim();
    if (!nextName || /[\\/]/.test(nextName) || nextName.startsWith('.')) {
      toast(t('笔记本名不能为空，不能含 / 或 \\，也不能以 . 开头'), 'error');
      return;
    }
    if (nextName === name && (icon ?? null) === (dir?.icon ?? null)) {
      toast(t('没有需要保存的修改'));
      return;
    }
    setSaving(true);
    let iconSaved = false;
    try {
      if ((icon ?? null) !== (dir?.icon ?? null)) {
        await api.updateDir({ path, icon });
        iconSaved = true;
      }
      if (nextName !== name) {
        const target = path.includes('/')
          ? `${path.slice(0, path.lastIndexOf('/'))}/${nextName}`
          : nextName;
        const oldPath = path;
        try {
          const { job_id } = await api.moveDir({ source_path: oldPath, target_path: target, mode: 'rename' });
          track(job_id, {
            type: 'move_dir',
            target: name,
            paths: [oldPath],
            onFinish: (job) => {
              refreshAll();
              if (job.status !== 'done') return;
              navigate(`/notebooks/manage?path=${encodeURIComponent(target)}`, { replace: true });
            },
            retry: async () => {
              const retried = await api.moveDir({ source_path: oldPath, target_path: target, mode: 'rename' });
              return retried.job_id;
            },
          });
        } catch (err) {
          if (iconSaved) {
            refreshAll();
            toast(t('图标已保存，但重命名失败：{msg}', { msg: errorText(err) }), 'error');
            return;
          }
          throw err;
        }
      }
      refreshAll();
      toast(t('已保存'));
    } catch (err) {
      toast(t('保存失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function exportNotebook() {
    if (notebookBusy || exportBusy) return;
    const dirPath = path;
    const targetName = name;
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
    }
  }

  async function removeNotebook() {
    if (notebookBusy || deleting) return;
    setDeleting(true);
    const oldPath = path;
    const targetName = name;
    try {
      const { job_id } = await api.deleteDir({ path: oldPath });
      setDeleteConfirming(false);
      setDeleteTyped('');
      track(job_id, {
        type: 'delete_dir',
        target: targetName,
        paths: [oldPath],
        onFinish: (job) => {
          refreshAll();
          if (job.status !== 'done') return;
          navigate('/notes');
        },
        retry: async () => {
          const retried = await api.deleteDir({ path: oldPath });
          return retried.job_id;
        },
      });
      toast(t('已提交删除任务，进度见任务中心'));
    } catch (err) {
      toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setDeleting(false);
    }
  }

  async function restore(item: TrashItem) {
    if (notebookBusy || trashBusy) return;
    setBusy(true);
    try {
      const noteId = item.note_id ?? undefined;
      const { job_id } = await api.restoreTrash({ note_id: noteId });
      track(job_id, {
        type: 'restore_dir',
        target: item.name,
        noteIds: noteId ? [noteId] : undefined,
        onFinish: refreshAll,
        retry: async () => {
          const retried = await api.restoreTrash({ note_id: noteId });
          return retried.job_id;
        },
      });
      toast(t('已开始恢复'));
    } catch (err) {
      if (isJobConflictError(err)) {
        toast(t('已有清理或恢复任务在进行，请稍后再试'), 'error');
      } else {
        toast(t('恢复失败：{msg}', { msg: errorText(err) }), 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  async function purge(item: TrashItem) {
    if (notebookBusy || trashBusy) return;
    setBusy(true);
    try {
      const noteId = item.note_id ?? undefined;
      const { job_id } = await api.purgeTrash({ scope: 'note', note_id: noteId });
      track(job_id, {
        type: 'purge_note',
        target: item.name,
        noteIds: noteId ? [noteId] : undefined,
        onFinish: refreshAll,
        retry: async () => {
          const retried = await api.purgeTrash({ scope: 'note', note_id: noteId });
          return retried.job_id;
        },
      });
      toast(t('已开始彻底删除'));
      setPurgeTarget(null);
    } catch (err) {
      if (isJobConflictError(err)) {
        toast(t('已有清理或恢复任务在进行，请稍后再试'), 'error');
      } else {
        toast(t('彻底删除失败：{msg}', { msg: errorText(err) }), 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  const navItems: Array<{ key: Tab; label: string; icon: ReactNode }> = [
    { key: 'info', label: t('笔记本信息'), icon: <Notebook size={15} /> },
    { key: 'stats', label: t('统计'), icon: <ChartColumn size={15} /> },
    { key: 'share', label: t('共享权限'), icon: <Share2 size={15} /> },
    { key: 'export', label: t('导出迁移'), icon: <CloudDownload size={15} /> },
    { key: 'trash', label: t('回收站'), icon: <Trash2 size={15} /> },
  ];

  if (!path) return <EmptyState title={t('未选择笔记本')} hint={t('请从左侧笔记本菜单进入管理。')} />;

  return (
    <div className={`notebook-manage${notebookLocked ? ' task-locked' : ''}`}>
      <aside className="manage-side">
        <button type="button" className="manage-back" onClick={goBack}>
          <ChevronLeft size={15} />
          <span className="manage-back-icon">{icon ?? <Notebook size={16} />}</span>
          <span className="manage-back-name">{draftName || name}</span>
        </button>
        <h1 className="manage-title">{t('笔记本管理')}</h1>
        <p className="manage-section">{t('设置')}</p>
        <nav className="manage-nav">
          {navItems.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className={`manage-nav-item${tab === entry.key ? ' on' : ''}`}
              onClick={() => setTab(entry.key)}
            >
              {entry.icon}
              <span>{entry.label}</span>
            </button>
          ))}
        </nav>
        <p className="manage-section">{t('危险操作')}</p>
        <nav className="manage-nav">
          <button
            type="button"
            className={`manage-nav-item danger${tab === 'delete' ? ' on' : ''}`}
            onClick={() => setTab('delete')}
          >
            <Trash2 size={15} />
            <span>{t('删除笔记本')}</span>
          </button>
        </nav>
      </aside>

      <section className="manage-main">
        {tab === 'info' && (
          <div className="manage-card">
            <h2>{t('笔记本信息')}</h2>
            <p className="caption">{t('修改笔记本的图标与名称。')}</p>
            <label className="label">{t('图标')}</label>
            <div className="icon-picker">
              <button
                type="button"
                className={`icon-choice${icon ? '' : ' on'}`}
                disabled={notebookLocked}
                onClick={() => setIcon(null)}
                aria-label={t('默认图标')}
              >
                <Notebook size={18} />
              </button>
              {ICON_PRESETS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`icon-choice${icon === value ? ' on' : ''}`}
                  disabled={notebookLocked}
                  onClick={() => setIcon(value)}
                  aria-label={value}
                >
                  {value}
                </button>
              ))}
            </div>
            <label className="label" htmlFor="notebook-name">{t('名称')}</label>
            <Input
              id="notebook-name"
              className="setting-input w-full"
              value={draftName}
              maxLength={64}
              disabled={notebookLocked}
              onChange={(event) => setDraftName(event.target.value)}
            />
            <div className="manage-actions">
              <Button type="button" variant="primary" disabled={saving || notebookLocked} onClick={() => void saveInfo()}>
                {saving ? t('保存中…') : t('保存')}
              </Button>
            </div>
          </div>
        )}

        {tab === 'stats' && <NotebookStatsPanel path={path} />}

        {tab === 'share' && (
          <div className="manage-card">
            <h2>{t('共享权限')}</h2>
            <p className="caption">{t('共享后成员可在「共享给我」中访问整个笔记本。')}</p>
            <div className="manage-actions">
              <Button
                type="button"
                variant="primary"
                disabled={notebookLocked}
                onClick={() => {
                  if (!notebookLocked) setShareOpen(true);
                }}
              >
                {t('设置共享')}
              </Button>
            </div>
            {dirShares.length === 0 ? (
              <EmptyState title={t('尚未共享')} hint={t('设置共享后，成员会出现在这里。')} />
            ) : (
              <ul className="manage-list">
                {dirShares.map((share) => (
                  <li key={share.share_id}>
                    <span>{share.grantee_name || share.grantee_uuid}</span>
                    <span className="caption">{share.level === 'edit' ? t('可编辑') : t('只读')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'export' && (
          <div className="manage-card">
            <h2>{t('导出迁移')}</h2>
            <p className="caption">{t('把整个笔记本导出为 ZIP，包含正文与图片。')}</p>
            <div className="manage-actions">
              <Button
                type="button"
                variant="primary"
                disabled={notebookLocked || exportLocked}
                onClick={() => setExportConfirming(true)}
              >
                <CloudDownload size={15} />
                {t('导出整个笔记本')}
              </Button>
            </div>
            {exportBusy && <TaskInlineProgress job={exportBusy} />}
          </div>
        )}

        {tab === 'delete' && (
          <div className="manage-card">
            <h2>{t('删除笔记本')}</h2>
            <p className="caption">
              {t('删除后无法恢复：笔记本及其中的全部笔记会被永久删除，不会进入回收站。')}
            </p>
            <div className="manage-actions">
              <Button
                type="button"
                variant="danger"
                disabled={deleting || notebookLocked}
                onClick={() => {
                  if (notebookLocked) return;
                  setDeleteTyped('');
                  setDeleteConfirming(true);
                }}
              >
                <Trash2 size={15} />
                {deleting ? t('处理中…') : t('删除笔记本')}
              </Button>
            </div>
          </div>
        )}

        {tab === 'trash' && (
          <div className="manage-card manage-card-wide">
            <div className="manage-trash-head">
              <div>
                <h2>{t('回收站')}</h2>
                <p className="caption">{t('这里只显示本笔记本删除的笔记，保留 14 天。')}</p>
              </div>
              <span className="sp" />
              <label className="trash-search">
                <Search size={15} />
                <Input
                  className="flex-1 border-0 bg-transparent"
                  value={trashQuery}
                  placeholder={t('搜索回收站')}
                  aria-label={t('搜索回收站')}
                  onChange={(event) => setTrashQuery(event.target.value)}
                />
              </label>
            </div>

            {trashBusy && <TaskInlineProgress job={trashBusy} />}

            <div className="trash-table manage-trash-table" role="table" aria-label={t('回收站')}>
              <div className="trash-table-row trash-table-head" role="row">
                <button
                  type="button"
                  className="trash-sort"
                  onClick={() => cycleTrashSort('name')}
                  aria-label={t('按名称排序')}
                >
                  {t('名称')} <span className="sort-mark">{trashSortMark('name')}</span>
                </button>
                <span role="columnheader">{t('操作者')}</span>
                <button
                  type="button"
                  className="trash-sort"
                  onClick={() => cycleTrashSort('deleted_at')}
                  aria-label={t('按删除时间排序')}
                >
                  {t('删除时间')} <span className="sort-mark">{trashSortMark('deleted_at')}</span>
                </button>
                <span role="columnheader">{t('操作')}</span>
              </div>
              {trash.isLoading && <div className="skeleton" style={{ height: 48, margin: 12 }} />}
              {trash.isError && (
                <EmptyState
                  title={t('加载失败')}
                  hint={errorText(trash.error)}
                  action={
                    <Button type="button" variant="secondary" size="sm" onClick={() => void trash.refetch()}>
                      {t('重试')}
                    </Button>
                  }
                />
              )}
              {!trash.isLoading &&
                !trash.isError &&
                trashItems.map((item) => {
                  const deleting = isItemDeleting(item);
                  return (
                    <div className="trash-table-row" role="row" key={item.path}>
                      <div className="trash-name" role="cell">
                        <FileText size={15} />
                        <span>{item.name.replace(/\.md$/, '')}</span>
                      </div>
                      <span role="cell" className="caption">{item.operator_name || '—'}</span>
                      <span role="cell" className="caption">{formatDateTime(item.deleted_at, uiLang)}</span>
                      <div className="trash-actions" role="cell">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy || notebookLocked || trashLocked}
                          onClick={() => void restore(item)}
                        >
                          {t('恢复')}
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          disabled={busy || notebookLocked || trashLocked}
                          onClick={() => setPurgeTarget(item)}
                        >
                          {deleting ? t('删除中…') : t('彻底删除')}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              {!trash.isLoading && !trash.isError && trashItems.length === 0 && (
                <EmptyState
                  title={trashQuery ? t('没有匹配的回收站内容') : t('回收站是空的')}
                  hint={t('删除的笔记会在这里保留 14 天。')}
                />
              )}
            </div>
          </div>
        )}
      </section>

      {notebookBusy && (
        <TaskBusyOverlay job={notebookBusy} message={t('笔记本任务进行中，当前笔记本只读')} />
      )}

      <ShareDrawer
        open={shareOpen}
        target={{ type: 'dir', dir: path, title: name }}
        onClose={() => {
          setShareOpen(false);
          void shares.refetch();
        }}
      />
      <ConfirmDialog
        open={!!purgeTarget}
        title={t('彻底删除')}
        body={purgeTarget ? t('「{name}」会被物理删除，无法恢复。', { name: purgeTarget.name }) : ''}
        confirmText={t('彻底删除')}
        busy={busy}
        onClose={() => setPurgeTarget(null)}
        onConfirm={() => purgeTarget && void purge(purgeTarget)}
      />
      <ConfirmDialog
        open={leaveConfirming}
        title={t('未保存的修改')}
        body={t('当前页面有未保存的修改，离开后修改将丢失。确定离开吗？')}
        confirmText={t('离开')}
        onClose={() => setLeaveConfirming(false)}
        onConfirm={() => {
          setLeaveConfirming(false);
          navigate(`/notes?dir=${encodeURIComponent(path)}`);
        }}
      />
      <ConfirmDialog
        open={exportConfirming}
        title={t('导出整个笔记本')}
        body={t('将把「{name}」导出为 ZIP 文件，是否继续？', { name })}
        confirmText={t('导出')}
        busy={notebookLocked || exportLocked}
        onClose={() => setExportConfirming(false)}
        onConfirm={() => {
          setExportConfirming(false);
          void exportNotebook();
        }}
      />
      <ConfirmDialog
        open={deleteConfirming}
        title={t('删除笔记本')}
        body={t('「{name}」及其中的全部笔记会被永久删除，不会进入回收站。请输入笔记本名称确认。', { name })}
        confirmText={t('永久删除')}
        busy={deleting}
        requireText={name}
        typed={deleteTyped}
        onTyped={setDeleteTyped}
        onConfirm={() => void removeNotebook()}
        onClose={() => {
          setDeleteConfirming(false);
          setDeleteTyped('');
        }}
      />
    </div>
  );
}
