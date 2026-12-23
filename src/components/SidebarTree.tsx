import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useMatch, useNavigate } from 'react-router-dom';
import { Button, Dropdown, Tooltip } from '../ui';
import type { MenuProps } from '../ui';
import { ArrowUpDown, ChevronDown, ChevronRight, CloudDownload, Ellipsis, FilePlus, FileText, Settings, Notebook, Pencil, Plus, Share2, Trash2, Inbox, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { MenuLabel } from './MenuLabel';
import { useAuth } from '../app/AuthContext';
import { NOTEBOOK_SCOPE_JOB_TYPES, useTaskBusy, useTaskCenter } from '../app/TaskCenter';
import { useI18n } from '../app/useI18n';
import { errorText, useToast } from '../app/ToastContext';
import { clearDirCache, readDirCache, writeDirCache } from '../lib/dirCache';
import { downloadUrl } from '../lib/format';
import { canNavigate, requestNewNote } from '../lib/events';
import { MAX_FILE_SIZE, uploadFile } from '../lib/files';
import { fetchAllIncomingShares } from '../lib/queries';
import { storageGet, storageSet } from '../lib/storage';
import type { DirItem, ShareItem } from '../lib/types';
import { baseName, dirName, joinPath } from '../lib/paths';
import { ConfirmDialog } from './Overlays';
import { ShareDrawer } from '../features/note/ShareDrawer';

type SortKey = 'name' | 'created' | 'updated';
type SortDir = 'asc' | 'desc';

const SORT_KEY = 'cloudjian.sort.notebooks';
const SORT_DIR_KEY = 'cloudjian.sort.notebooks.dir';

function readSort(): { sort: SortKey; sortDir: SortDir } {
  const sort = storageGet(SORT_KEY);
  const dir = storageGet(SORT_DIR_KEY);
  return {
    sort: sort === 'created' || sort === 'updated' ? sort : 'name',
    sortDir: dir === 'desc' ? 'desc' : 'asc',
  };
}

function useTreeNavigate() {
  const navigate = useNavigate();
  return (url: string) => {
    if (canNavigate()) navigate(url);
  };
}

function TreeAddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip title={label}>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="tree-add !h-6 !w-6 !p-0"
        aria-label={label}
        onClick={(event) => {
          event.stopPropagation();
          onClick();
        }}
      >
        <Plus size={13} />
      </Button>
    </Tooltip>
  );
}

function TreeToggle({ open, name, onToggle }: { open: boolean; name: string; onToggle: () => void }) {
  const { t } = useI18n();
  const label = open ? t('收起笔记本') : t('展开笔记本');
  return (
    <Tooltip title={label}>
      <button
        type="button"
        className="tree-caret"
        aria-label={`${label} · ${name}`}
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
      </button>
    </Tooltip>
  );
}

export function MineTree() {
  const go = useTreeNavigate();
  const { t } = useI18n();
  const location = useLocation();
  const currentDir = new URLSearchParams(location.search).get('dir') ?? '';
  const match = useMatch('/notes/:noteId');
  const [open, setOpen] = useState(true);
  const [sortState, setSortState] = useState(readSort);
  const { sort, sortDir } = sortState;
  const { session } = useAuth();
  const userUuid = session?.user.user_uuid ?? 'anonymous';
  const root = useQuery({
    queryKey: ['dirs', 'mine', userUuid, '', sort, sortDir],
    queryFn: ({ signal }) => api.getDirs({ scope: 'mine', path: '', sort, sort_dir: sortDir }, { signal }),
    initialData: () => {
      const items = readDirCache(userUuid, '');
      return items ? { items } : undefined;
    },
    staleTime: 0,
  });

  useEffect(() => {
    if (root.data) writeDirCache(userUuid, '', root.data.items);
  }, [userUuid, root.data]);

  function changeSort(next: { sort?: SortKey; sortDir?: SortDir }) {
    setSortState((prev) => {
      const value = { ...prev, ...next };
      storageSet(SORT_KEY, value.sort);
      storageSet(SORT_DIR_KEY, value.sortDir);
      return value;
    });
  }

  const sortMenu: MenuProps = {
    items: [
      {
        type: 'group',
        label: t('排序方式'),
        children: ([
          ['name', t('名称')],
          ['created', t('创建时间')],
          ['updated', t('更新时间')],
        ] as Array<[SortKey, string]>).map(([key, label]) => ({
          key: `sort:${key}`,
          label: <MenuLabel active={sort === key}>{label}</MenuLabel>,
        })),
      },
      { type: 'divider' },
      { key: 'dir:asc', label: <MenuLabel active={sortDir === 'asc'}>{t('升序')}</MenuLabel> },
      { key: 'dir:desc', label: <MenuLabel active={sortDir === 'desc'}>{t('降序')}</MenuLabel> },
    ],
    onClick: ({ key }) => {
      if (key.startsWith('sort:')) changeSort({ sort: key.slice(5) as SortKey });
      if (key === 'dir:asc') changeSort({ sortDir: 'asc' });
      if (key === 'dir:desc') changeSort({ sortDir: 'desc' });
    },
  };

  if (root.isLoading) {
    return (
      <div className="tree">
        <div className="skeleton" style={{ width: '80%', margin: '8px 10px' }} />
        <div className="skeleton" style={{ width: '62%', margin: '8px 10px' }} />
      </div>
    );
  }

  return (
    <div className="tree">
      <div
        className="tree-node lq-interactive tree-root"
        role="button"
        tabIndex={0}
        onClick={() => go('/notes')}
        onKeyDown={(event) => {
          if (event.key === 'Enter') go('/notes');
        }}
      >
        <Tooltip title={open ? t('收起笔记本') : t('展开笔记本')}>
          <button
            type="button"
            className="tree-caret caret-lg"
            aria-label={open ? t('收起笔记本') : t('展开笔记本')}
            onClick={(event) => {
              event.stopPropagation();
              setOpen((prev) => !prev);
            }}
          >
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        </Tooltip>
        <span className="tree-label tree-root-label">{t('笔记本')}</span>
        <Tooltip title={t('笔记本排序')}>
          <span>
            <Dropdown menu={sortMenu} trigger={['click']} placement="bottomLeft">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="tree-add tree-sort !h-6 !w-6 !p-0"
                aria-label={t('笔记本排序')}
                onClick={(event) => event.stopPropagation()}
              >
                <ArrowUpDown size={14} />
              </Button>
            </Dropdown>
          </span>
        </Tooltip>
      </div>
      {open &&
        root.data?.items.filter((item) => item.type === 'dir').map((item) =>
          item.type === 'dir' ? (
            <MineDirNode
              key={item.path}
              item={item}
              depth={0}
              currentDir={currentDir}
              activeNote={match?.params.noteId ?? null}
              sort={sort}
              sortDir={sortDir}
            />
          ) : (
            <MineNoteNode key={item.path} item={item} depth={0} activeNote={match?.params.noteId ?? null} />
          ),
        )}
      {open && root.data?.items.length === 0 && (
        <p className="caption" style={{ padding: '8px 10px' }}>{t('还没有笔记本')}</p>
      )}
    </div>
  );
}

function MineDirNode({
  item,
  depth,
  currentDir,
  activeNote,
  sort,
  sortDir,
}: {
  item: DirItem;
  depth: number;
  currentDir: string;
  activeNote: string | null;
  sort: SortKey;
  sortDir: SortDir;
}) {
  const go = useTreeNavigate();
  const { session } = useAuth();
  const userUuid = session?.user.user_uuid ?? 'anonymous';
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const { track } = useTaskCenter();
  const notebookBusy = useTaskBusy({ path: item.path, types: NOTEBOOK_SCOPE_JOB_TYPES });
  const exportBusy = useTaskBusy({ path: item.path, types: ['export_dir'] });
  const [open, setOpen] = useState(currentDir === item.path || currentDir.startsWith(`${item.path}/`));
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(item.name);
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleteTyped, setDeleteTyped] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [exportConfirming, setExportConfirming] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const children = useQuery({
    queryKey: ['dirs', 'mine', userUuid, item.path, sort, sortDir],
    queryFn: ({ signal }) =>
      api.getDirs({ scope: 'mine', path: item.path, sort, sort_dir: sortDir }, { signal }),
    initialData: () => {
      const items = readDirCache(userUuid, item.path);
      return items ? { items } : undefined;
    },
    staleTime: 0,
    enabled: open,
  });

  useEffect(() => {
    if (children.data) writeDirCache(userUuid, item.path, children.data.items);
  }, [userUuid, item.path, children.data]);

  useEffect(() => {
    if (currentDir && (currentDir === item.path || currentDir.startsWith(`${item.path}/`))) {
      setOpen(true);
    }
  }, [currentDir, item.path]);

  function selectDir() {
    setOpen(true);
    if (currentDir !== item.path || !!activeNote) go(`/notes?dir=${encodeURIComponent(item.path)}`);
  }

  /** 改名 / 删除后旧路径的缓存全部作废，回收站计数也要重新拉。 */
  function refreshTree() {
    clearDirCache(userUuid);
    void queryClient.invalidateQueries({ queryKey: ['dirs'] });
    void queryClient.invalidateQueries({ queryKey: ['notes'] });
    void queryClient.invalidateQueries({ queryKey: ['trash'] });
    void queryClient.invalidateQueries({ queryKey: ['shares'] });
    void queryClient.invalidateQueries({ queryKey: ['graph'] });
  }

  function startRename() {
    setDraft(item.name);
    setRenaming(true);
  }

  async function submitRename() {
    if (!renaming || notebookBusy) return;
    const name = draft.trim();
    if (name === item.name) {
      setRenaming(false);
      return;
    }
    if (!name || /[\\/]/.test(name) || name.startsWith('.')) {
      toast(t('笔记本名不能为空，不能含 / 或 \\，也不能以 . 开头'), 'error');
      return;
    }
    const oldPath = item.path;
    const targetPath = joinPath(dirName(oldPath), name);
    try {
      const { job_id } = await api.moveDir({ source_path: oldPath, target_path: targetPath, mode: 'rename' });
      setRenaming(false);
      track(job_id, {
        type: 'move_dir',
        target: item.name,
        paths: [oldPath],
        onFinish: (job) => {
          refreshTree();
          if (job.status !== 'done') return;
          if (currentDir === oldPath) {
            go(`/notes?dir=${encodeURIComponent(targetPath)}`);
          } else if (currentDir.startsWith(`${oldPath}/`)) {
            go(`/notes?dir=${encodeURIComponent(`${targetPath}${currentDir.slice(oldPath.length)}`)}`);
          }
        },
        retry: async () => {
          const retried = await api.moveDir({ source_path: oldPath, target_path: targetPath, mode: 'rename' });
          return retried.job_id;
        },
      });
      toast(t('已开始重命名笔记本'));
    } catch (err) {
      toast(t('重命名失败：{msg}', { msg: errorText(err) }), 'error');
    }
  }

  async function uploadAttachments(fileList: FileList | null) {
    const files = Array.from(fileList ?? []);
    if (!files.length || uploading) return;
    if (files.some((file) => file.size > MAX_FILE_SIZE)) {
      toast(t('单个文件不能超过 50MB'), 'error');
      if (uploadInputRef.current) uploadInputRef.current.value = '';
      return;
    }
    setUploading(true);
    let done = 0;
    try {
      for (const file of files) {
        await uploadFile(file);
        done += 1;
      }
      await queryClient.invalidateQueries({ queryKey: ['files'] });
      toast(t('已上传 {count} 个附件', { count: done }));
    } catch (err) {
      toast(t('上传失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setUploading(false);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  }

  /** 笔记本行的次要操作收进「更多」菜单，避免侧栏每行挂一排按钮。 */
  const moreMenu: MenuProps = {
    items: [
      {
        type: 'group',
        label: t('新建'),
        children: [
          { key: 'new-note', icon: <FilePlus size={14} />, label: t('新建笔记'), disabled: !!notebookBusy },
          {
            key: 'upload-file',
            icon: <Upload size={14} />,
            label: uploading ? t('上传中…') : t('上传文件'),
            disabled: uploading || !!notebookBusy,
          },
        ],
      },
      { type: 'divider' },
      { key: 'manage', icon: <Settings size={14} />, label: t('笔记本管理') },
      { key: 'rename', icon: <Pencil size={14} />, label: t('重命名'), disabled: !!notebookBusy },
      {
        key: 'export',
        icon: <CloudDownload size={14} />,
        label: exportBusy ? t('正在导出…') : t('导出'),
        disabled: !!notebookBusy || !!exportBusy,
      },
      { key: 'share', icon: <Share2 size={14} />, label: t('分享'), disabled: !!notebookBusy },
      { type: 'divider' },
      { key: 'delete', icon: <Trash2 size={14} />, label: t('删除'), danger: true, disabled: !!notebookBusy },
    ],
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation();
      if (key === 'manage') {
        go(`/notebooks/manage?path=${encodeURIComponent(item.path)}`);
        return;
      }
      if (key === 'export') {
        if (!notebookBusy && !exportBusy) setExportConfirming(true);
        return;
      }
      if (notebookBusy) return;
      if (key === 'new-note') requestNewNote({ dir: item.path });
      if (key === 'upload-file') uploadInputRef.current?.click();
      if (key === 'rename') startRename();
      if (key === 'share') setShareOpen(true);
      if (key === 'delete') {
        setDeleteTyped('');
        setConfirming(true);
      }
    },
  };

  async function exportDir() {
    if (notebookBusy || exportBusy) return;
    try {
      const result = await api.createExport({ category_path: item.path, recursive: true });
      if (result.job_id) {
        track(result.job_id, {
          type: 'export_dir',
          target: item.name,
          paths: [item.path],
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
            const retried = await api.createExport({ category_path: item.path, recursive: true });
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

  async function removeDir() {
    if (notebookBusy) return;
    setDeleting(true);
    const oldPath = item.path;
    try {
      const { job_id } = await api.deleteDir({ path: oldPath });
      setConfirming(false);
      track(job_id, {
        type: 'delete_dir',
        target: item.name,
        paths: [oldPath],
        onFinish: (job) => {
          refreshTree();
          if (job.status === 'done' && (currentDir === oldPath || currentDir.startsWith(`${oldPath}/`))) {
            go('/notes');
          }
        },
        retry: async () => {
          const retried = await api.deleteDir({ path: oldPath });
          return retried.job_id;
        },
      });
      toast(t('笔记本已删除'));
    } catch (err) {
      toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <div
        className={`tree-node lq-interactive${currentDir === item.path && !activeNote ? ' on' : ''}${
          notebookBusy ? ' tree-busy' : ''
        }`}
        style={{ paddingLeft: 8 + depth * 16 }}
        role="button"
        tabIndex={0}
        onClick={selectDir}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            selectDir();
          }
        }}
      >
        {item.icon ? <span className="tree-icon" aria-hidden="true">{item.icon}</span> : <Notebook size={14} />}
        {renaming ? (
          <input
            className="tree-rename"
            value={draft}
            autoFocus
            aria-label={t('新笔记本名')}
            onClick={(event) => event.stopPropagation()}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter') void submitRename();
              if (event.key === 'Escape') setRenaming(false);
            }}
            onBlur={() => setRenaming(false)}
          />
        ) : (
          <span className="tree-label">{item.name}</span>
        )}
        {notebookBusy && (
          <span className="caption tree-busy-progress">
            {notebookBusy.total > 0 ? `${notebookBusy.progress}/${notebookBusy.total}` : t('处理中…')}
          </span>
        )}
        {!renaming && (
          <Tooltip title={t('更多操作')}>
            <span>
              <Dropdown menu={moreMenu} trigger={['click']} placement="bottomRight">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="tree-add !h-6 !w-6 !p-0"
                  aria-label={t('更多操作')}
                  onClick={(event) => event.stopPropagation()}
                >
                  <Ellipsis size={15} />
                </Button>
              </Dropdown>
            </span>
          </Tooltip>
        )}
      </div>
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        hidden
        onChange={(event) => void uploadAttachments(event.target.files)}
      />
      {renaming && (
        <div className="tree-rename-static" style={{ paddingLeft: 8 + depth * 16 + 23 }}>
          {draft || item.name}
        </div>
      )}
      {children.data?.items.filter((child) => child.type === 'dir').map((child) =>
        child.type === 'dir' ? (
          <MineDirNode
            key={child.path}
            item={child}
            depth={depth + 1}
            currentDir={currentDir}
            activeNote={activeNote}
            sort={sort}
            sortDir={sortDir}
          />
        ) : (
          <MineNoteNode key={child.path} item={child} depth={depth + 1} activeNote={activeNote} />
        ),
      )}
        <ConfirmDialog
          open={confirming}
          title={t('删除笔记本')}
          body={t('「{name}」及其中的全部笔记会被永久删除，不会进入回收站。请输入笔记本名称确认。', { name: item.name })}
          confirmText={t('永久删除')}
          busy={deleting}
          requireText={item.name}
          typed={deleteTyped}
          onTyped={setDeleteTyped}
          onConfirm={() => void removeDir()}
          onClose={() => {
            setConfirming(false);
            setDeleteTyped('');
          }}
        />
      <ShareDrawer
        open={shareOpen}
        target={{ type: 'dir', dir: item.path, title: item.name }}
        onClose={() => setShareOpen(false)}
      />
      <ConfirmDialog
        open={exportConfirming}
        title={t('导出笔记本')}
        body={t('将把「{name}」导出为 ZIP 文件，是否继续？', { name: item.name })}
        confirmText={t('导出')}
        danger={false}
        onConfirm={() => {
          setExportConfirming(false);
          void exportDir();
        }}
        onClose={() => setExportConfirming(false)}
      />
    </>
  );
}

function MineNoteNode({ item, depth, activeNote }: { item: DirItem; depth: number; activeNote: string | null }) {
  const go = useTreeNavigate();
  return (
    <button
      type="button"
      className={`tree-node lq-interactive${activeNote === item.note_id ? ' on' : ''}`}
      style={{ paddingLeft: 8 + depth * 16 }}
      onClick={() => {
        if (activeNote === item.note_id) return;
        go(`/notes/${item.note_id}?dir=${encodeURIComponent(dirName(item.path))}`);
      }}
    >
      <span className="tree-caret" />
      <FileText size={14} />
      <span className="tree-label">{item.title?.trim() || item.name.replace(/\.md$/, '')}</span>
    </button>
  );
}

export function SharedTree() {
  const go = useTreeNavigate();
  const { t } = useI18n();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const currentShare = params.get('share') ?? '';
  const currentDir = params.get('dir') ?? '';
  const match = useMatch('/shared/:noteId');
  const shares = useQuery({
    queryKey: ['shares', 'incoming', 'all'],
    queryFn: ({ signal }) => fetchAllIncomingShares({ signal }),
  });

  if (shares.isLoading) {
    return (
      <div className="tree">
        <div className="skeleton" style={{ width: '80%', margin: '8px 10px' }} />
      </div>
    );
  }

  const items = shares.data ?? [];
  if (items.length === 0) {
    return <div className="tree" />;
  }

  return (
    <div className="tree">
      <button
        type="button"
        className={`tree-node lq-interactive${!currentShare && !match ? ' on' : ''}`}
        onClick={() => go('/shared')}
      >
        <span className="tree-caret" />
        <Inbox size={14} />
        <span className="tree-label">{t('共享收件箱')}</span>
      </button>
      {items.filter((share) => share.target_type === 'dir').map((share) =>
        share.target_type === 'dir' ? (
          <SharedDirNode
            key={share.share_id}
            share={share}
            depth={0}
            currentShare={currentShare}
            currentDir={currentDir}
            activeNote={match?.params.noteId ?? null}
          />
        ) : (
          <button
            key={share.share_id}
            type="button"
            className={`tree-node lq-interactive${match?.params.noteId === share.target_note_id ? ' on' : ''}`}
            title={t('{owner} 共享的笔记', { owner: share.owner_name })}
            onClick={() => {
              if (match?.params.noteId === share.target_note_id) return;
              go(`/shared/${share.target_note_id}?share=${share.share_id}`);
            }}
          >
            <span className="tree-caret" />
            <FileText size={14} />
            <span className="tree-label">{share.owner_name} · {t('共享笔记')}</span>
          </button>
        ),
      )}
    </div>
  );
}

function SharedDirNode({
  share,
  depth,
  currentShare,
  currentDir,
  activeNote,
}: {
  share: ShareItem;
  depth: number;
  currentShare: string;
  currentDir: string;
  activeNote: string | null;
}) {
  const go = useTreeNavigate();
  const { t } = useI18n();
  const root = share.target_dir ?? '';
  const rootName = baseName(root);
  const [open, setOpen] = useState(
    currentShare === share.share_id && (currentDir === root || currentDir.startsWith(`${root}/`)),
  );
  const children = useQuery({
    queryKey: ['dirs', 'shared', share.share_id, root],
    queryFn: ({ signal }) =>
      api.getDirs({ scope: 'shared', share_id: share.share_id, path: root }, { signal }),
    enabled: open,
  });

  useEffect(() => {
    if (
      currentShare === share.share_id &&
      (currentDir === root || currentDir.startsWith(`${root}/`))
    ) {
      setOpen(true);
    }
  }, [currentShare, currentDir, root, share.share_id]);

  function selectDir() {
    setOpen(true);
    if (currentShare !== share.share_id || currentDir !== root || !!activeNote) {
      go(`/shared?share=${share.share_id}&dir=${encodeURIComponent(root)}`);
    }
  }

  return (
    <>
      <div
        className={`tree-node lq-interactive${currentShare === share.share_id && currentDir === root ? ' on' : ''}`}
        style={{ paddingLeft: 8 + depth * 16 }}
        role="button"
        tabIndex={0}
        title={t('{owner} 共享的笔记本', { owner: share.owner_name })}
        onClick={selectDir}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            selectDir();
          }
        }}
      >
        <TreeToggle open={open} name={rootName} onToggle={() => setOpen((prev) => !prev)} />
        <Notebook size={14} />
        <span className="tree-label">{rootName}</span>
        {share.owner_name && (
          <span className="tree-owner" title={share.owner_name}>{share.owner_name}</span>
        )}
        <span className={`badge ${share.level === 'edit' ? 'ok' : 'warn'}`}>
          {share.level === 'edit' ? t('可编辑') : t('只读')}
        </span>
        {share.level === 'edit' && (
          <TreeAddButton
            label={t('在「{name}」下新建笔记', { name: rootName })}
            onClick={() => requestNewNote({ dir: root, shareId: share.share_id })}
          />
        )}
      </div>
      {open &&
        children.data?.items.filter((child) => child.type === 'dir').map((child) =>
          child.type === 'dir' ? (
            <SharedChildDir
              key={child.path}
              item={child}
              depth={depth + 1}
              currentShare={currentShare}
              currentDir={currentDir}
              activeNote={activeNote}
            />
          ) : (
            <button
              key={child.path}
              type="button"
              className={`tree-node lq-interactive${activeNote === child.note_id ? ' on' : ''}`}
              style={{ paddingLeft: 8 + (depth + 1) * 16 }}
              onClick={() => {
                if (activeNote === child.note_id) return;
                go(
                  `/shared/${child.note_id}?share=${child.share_id ?? share.share_id}&dir=${encodeURIComponent(dirName(child.path))}`,
                );
              }}
            >
              <span className="tree-caret" />
              <FileText size={14} />
              <span className="tree-label">{child.title?.trim() || child.name.replace(/\.md$/, '')}</span>
            </button>
          ),
        )}
    </>
  );
}

function SharedChildDir({
  item,
  depth,
  currentShare,
  currentDir,
  activeNote,
}: {
  item: DirItem;
  depth: number;
  currentShare: string;
  currentDir: string;
  activeNote: string | null;
}) {
  const go = useTreeNavigate();
  const { t } = useI18n();
  const shareId = item.share_id ?? currentShare;
  const [open, setOpen] = useState(
    currentShare === shareId && (currentDir === item.path || currentDir.startsWith(`${item.path}/`)),
  );
  const children = useQuery({
    queryKey: ['dirs', 'shared', shareId, item.path],
    queryFn: ({ signal }) =>
      api.getDirs({ scope: 'shared', share_id: shareId, path: item.path }, { signal }),
    enabled: open,
  });

  useEffect(() => {
    if (
      currentShare === shareId &&
      (currentDir === item.path || currentDir.startsWith(`${item.path}/`))
    ) {
      setOpen(true);
    }
  }, [currentShare, currentDir, item.path, shareId]);

  function selectDir() {
    setOpen(true);
    if (currentShare !== shareId || currentDir !== item.path || !!activeNote) {
      go(`/shared?share=${shareId}&dir=${encodeURIComponent(item.path)}`);
    }
  }

  return (
    <>
      <div
        className={`tree-node lq-interactive${currentShare === shareId && currentDir === item.path ? ' on' : ''}`}
        style={{ paddingLeft: 8 + depth * 16 }}
        role="button"
        tabIndex={0}
        onClick={selectDir}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            selectDir();
          }
        }}
      >
        <TreeToggle open={open} name={item.name} onToggle={() => setOpen((prev) => !prev)} />
        <Notebook size={14} />
        <span className="tree-label">{item.name}</span>
        {item.level === 'edit' && (
          <TreeAddButton
            label={t('在「{name}」下新建笔记', { name: item.name })}
            onClick={() => requestNewNote({ dir: item.path, shareId })}
          />
        )}
      </div>
      {open &&
        children.data?.items.filter((child) => child.type === 'dir').map((child) =>
          child.type === 'dir' ? (
            <SharedChildDir
              key={child.path}
              item={child}
              depth={depth + 1}
              currentShare={currentShare}
              currentDir={currentDir}
              activeNote={activeNote}
            />
          ) : (
            <button
              key={child.path}
              type="button"
              className={`tree-node lq-interactive${activeNote === child.note_id ? ' on' : ''}`}
              style={{ paddingLeft: 8 + (depth + 1) * 16 }}
              onClick={() => {
                if (activeNote === child.note_id) return;
                go(
                  `/shared/${child.note_id}?share=${child.share_id ?? currentShare}&dir=${encodeURIComponent(dirName(child.path))}`,
                );
              }}
            >
              <span className="tree-caret" />
              <FileText size={14} />
              <span className="tree-label">{child.title?.trim() || child.name.replace(/\.md$/, '')}</span>
            </button>
          ),
        )}
    </>
  );
}

