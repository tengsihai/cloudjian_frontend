import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useMatch, useNavigate } from 'react-router-dom';
import { Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  FileTextOutlined,
  BookOutlined,
  CloudDownloadOutlined,
  FolderAddOutlined,
  InboxOutlined,
  PlusOutlined,
  ShareAltOutlined,
  SortAscendingOutlined,
} from '@ant-design/icons';
import { api } from '../lib/api';
import { ApiError } from '../lib/errors';
import { downloadUrl } from '../lib/format';
import { MenuLabel } from './MenuLabel';
import { useAuth } from '../app/AuthContext';
import { useTaskCenter } from '../app/TaskCenter';
import { useI18n } from '../app/useI18n';
import { errorText, useToast } from '../app/ToastContext';
import { clearDirCache, readDirCache, writeDirCache } from '../lib/dirCache';
import { canNavigate, requestNewNote } from '../lib/events';
import type { DirItem, ShareItem } from '../lib/types';
import { baseName, dirName, joinPath } from '../lib/paths';
import { ConfirmDialog } from './Overlays';
import { ShareDrawer } from '../features/note/ShareDrawer';

type SortKey = 'name' | 'created' | 'updated';
type SortDir = 'asc' | 'desc';

const SORT_KEY = 'cloudjian.sort.notebooks';
const SORT_DIR_KEY = 'cloudjian.sort.notebooks.dir';

function readSort(): { sort: SortKey; sortDir: SortDir } {
  const sort = localStorage.getItem(SORT_KEY);
  const dir = localStorage.getItem(SORT_DIR_KEY);
  return {
    sort: sort === 'created' || sort === 'updated' ? sort : 'name',
    sortDir: dir === 'desc' ? 'desc' : 'asc',
  };
}

function caret(open: boolean) {
  return open ? '▾' : '▸';
}

function useTreeNavigate() {
  const navigate = useNavigate();
  return (url: string) => {
    if (canNavigate()) navigate(url);
  };
}

function TreeAddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="tree-add"
      title={label}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      <PlusOutlined />
    </button>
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
    queryFn: () => api.getDirs({ scope: 'mine', path: '', sort, sort_dir: sortDir }),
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
      localStorage.setItem(SORT_KEY, value.sort);
      localStorage.setItem(SORT_DIR_KEY, value.sortDir);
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
        className="tree-node tree-root"
        role="button"
        tabIndex={0}
        onClick={() => go('/notes')}
        onKeyDown={(event) => {
          if (event.key === 'Enter') go('/notes');
        }}
      >
        <button
          type="button"
          className="tree-caret caret-lg"
          aria-label={open ? t('收起笔记本') : t('展开笔记本')}
          onClick={(event) => {
            event.stopPropagation();
            setOpen((prev) => !prev);
          }}
        >
          {caret(open)}
        </button>
        <span className="tree-label tree-root-label">{t('笔记本')}</span>
        <Dropdown menu={sortMenu} trigger={['click']} placement="bottomLeft">
          <button
            type="button"
            className="tree-add tree-sort"
            title={t('笔记本排序')}
            aria-label={t('笔记本排序')}
            onClick={(event) => event.stopPropagation()}
          >
            <SortAscendingOutlined />
          </button>
        </Dropdown>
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
  autoRenamePath = '',
}: {
  item: DirItem;
  depth: number;
  currentDir: string;
  activeNote: string | null;
  sort: SortKey;
  sortDir: SortDir;
  autoRenamePath?: string;
}) {
  const go = useTreeNavigate();
  const { session } = useAuth();
  const userUuid = session?.user.user_uuid ?? 'anonymous';
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const { track } = useTaskCenter();
  const [open, setOpen] = useState(currentDir === item.path || currentDir.startsWith(`${item.path}/`));
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(item.name);
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [groupBusy, setGroupBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pendingRename, setPendingRename] = useState('');
  const children = useQuery({
    queryKey: ['dirs', 'mine', userUuid, item.path, sort, sortDir],
    queryFn: () => api.getDirs({ scope: 'mine', path: item.path, sort, sort_dir: sortDir }),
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

  // 新建分组后，节点挂载时自动进入行内重命名。
  useEffect(() => {
    if (autoRenamePath && autoRenamePath === item.path) {
      setOpen(true);
      setDraft(item.name);
      setRenaming(true);
    }
  }, [autoRenamePath, item.path, item.name]);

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
  }

  function startRename() {
    setDraft(item.name);
    setRenaming(true);
  }

  /** 在笔记本下新建分组：默认「新分组」，重名时依次追加序号。 */
  async function createGroup() {
    if (groupBusy) return;
    setGroupBusy(true);
    try {
      let created: { path: string } | null = null;
      for (let attempt = 1; attempt <= 20 && !created; attempt += 1) {
        const name = attempt === 1 ? t('新分组') : `${t('新分组')} ${attempt}`;
        try {
          created = await api.createDir({ path: item.path, name });
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) continue;
          throw err;
        }
      }
      if (!created) throw new Error(t('同名分组过多，请先整理现有分组'));
      setOpen(true);
      setPendingRename(created.path);
      clearDirCache(userUuid);
      await queryClient.invalidateQueries({ queryKey: ['dirs'] });
      // 子节点可能在下一轮渲染才挂载，挂载时按 pendingRename 自动进入行内重命名。
      setPendingRename(created.path);
    } catch (err) {
      toast(t('新建分组失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setGroupBusy(false);
    }
  }

  async function exportDir() {
    if (exporting) return;
    setExporting(true);
    try {
      const result = await api.createExport({ category_path: item.path, recursive: true });
      if (result.job_id) {
        const jobId = result.job_id;
        track(jobId, t('正在导出「{name}」…', { name: item.name }), () => {
          void api
            .getExport(jobId)
            .then((done) => {
              if (done.download_url) downloadUrl(done.download_url);
            })
            .catch(() => undefined);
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

  async function submitRename() {
    if (!renaming) return;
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
      track(job_id, t('正在重命名「{name}」…', { name: item.name }), () => {
        refreshTree();
        if (currentDir === oldPath) {
          go(`/notes?dir=${encodeURIComponent(targetPath)}`);
        } else if (currentDir.startsWith(`${oldPath}/`)) {
          go(`/notes?dir=${encodeURIComponent(`${targetPath}${currentDir.slice(oldPath.length)}`)}`);
        }
      });
      toast(t('已开始重命名笔记本'));
    } catch (err) {
      toast(t('重命名失败：{msg}', { msg: errorText(err) }), 'error');
    }
  }

  async function removeDir() {
    setDeleting(true);
    const oldPath = item.path;
    try {
      const { job_id } = await api.deleteDir({ path: oldPath });
      setConfirming(false);
      track(job_id, t('正在删除「{name}」…', { name: item.name }), () => {
        refreshTree();
        if (currentDir === oldPath || currentDir.startsWith(`${oldPath}/`)) go('/notes');
      });
      toast(t('笔记本已移入回收站'));
    } catch (err) {
      toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <div
        className={`tree-node${currentDir === item.path && !activeNote ? ' on' : ''}`}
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
        <BookOutlined />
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
          <span className="tree-label" title={item.path}>{item.name}</span>
        )}
        {!renaming && (
          <>
            <button
              type="button"
              className="tree-add"
              title={t('重命名「{name}」', { name: item.name })}
              aria-label={t('重命名「{name}」', { name: item.name })}
              onClick={(event) => {
                event.stopPropagation();
                startRename();
              }}
            >
              <EditOutlined />
            </button>
            <button
              type="button"
              className="tree-add"
              title={t('分享「{name}」', { name: item.name })}
              aria-label={t('分享「{name}」', { name: item.name })}
              onClick={(event) => {
                event.stopPropagation();
                setShareOpen(true);
              }}
            >
              <ShareAltOutlined />
            </button>
            <button
              type="button"
              className="tree-add"
              title={t('导出「{name}」', { name: item.name })}
              aria-label={t('导出「{name}」', { name: item.name })}
              disabled={exporting}
              onClick={(event) => {
                event.stopPropagation();
                void exportDir();
              }}
            >
              <CloudDownloadOutlined />
            </button>
            <button
              type="button"
              className="tree-add danger"
              title={t('删除「{name}」', { name: item.name })}
              aria-label={t('删除「{name}」', { name: item.name })}
              onClick={(event) => {
                event.stopPropagation();
                setConfirming(true);
              }}
            >
              <DeleteOutlined />
            </button>
            <button
              type="button"
              className="tree-add"
              title={t('在「{name}」下新建分组', { name: item.name })}
              aria-label={t('在「{name}」下新建分组', { name: item.name })}
              disabled={groupBusy}
              onClick={(event) => {
                event.stopPropagation();
                void createGroup();
              }}
            >
              <FolderAddOutlined />
            </button>
            <TreeAddButton
              label={t('在「{name}」下新建笔记', { name: item.name })}
              onClick={() => requestNewNote({ dir: item.path })}
            />
          </>
        )}
      </div>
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
            autoRenamePath={pendingRename}
          />
        ) : (
          <MineNoteNode key={child.path} item={child} depth={depth + 1} activeNote={activeNote} />
        ),
      )}
      <ConfirmDialog
        open={confirming}
        title={t('删除笔记本')}
        body={t('「{name}」及其中的全部笔记会移入回收站，30 天内可恢复。', { name: item.name })}
        confirmText={t('删除')}
        busy={deleting}
        onConfirm={() => void removeDir()}
        onClose={() => setConfirming(false)}
      />
      <ShareDrawer
        open={shareOpen}
        target={{ type: 'dir', dir: item.path, title: item.name }}
        onClose={() => setShareOpen(false)}
      />
    </>
  );
}

function MineNoteNode({ item, depth, activeNote }: { item: DirItem; depth: number; activeNote: string | null }) {
  const go = useTreeNavigate();
  return (
    <button
      type="button"
      className={`tree-node${activeNote === item.note_id ? ' on' : ''}`}
      style={{ paddingLeft: 8 + depth * 16 }}
      title={item.path}
      onClick={() => {
        if (activeNote === item.note_id) return;
        go(`/notes/${item.note_id}?dir=${encodeURIComponent(dirName(item.path))}`);
      }}
    >
      <span className="tree-caret" />
      <FileTextOutlined />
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
    queryKey: ['shares', 'incoming', 'tree'],
    queryFn: () => api.getShares({ scope: 'incoming', page_size: 50 }),
  });

  if (shares.isLoading) {
    return (
      <div className="tree">
        <div className="skeleton" style={{ width: '80%', margin: '8px 10px' }} />
      </div>
    );
  }

  const items = shares.data?.items ?? [];
  if (items.length === 0) {
    return <div className="tree" />;
  }

  return (
    <div className="tree">
      <button
        type="button"
        className={`tree-node${!currentShare && !match ? ' on' : ''}`}
        onClick={() => go('/shared')}
      >
        <span className="tree-caret" />
        <InboxOutlined />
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
            className={`tree-node${match?.params.noteId === share.target_note_id ? ' on' : ''}`}
            title={t('{owner} 共享的笔记', { owner: share.owner_name })}
            onClick={() => {
              if (match?.params.noteId === share.target_note_id) return;
              go(`/shared/${share.target_note_id}?share=${share.share_id}`);
            }}
          >
            <span className="tree-caret" />
            <FileTextOutlined />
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
  const children = useQuery({
    queryKey: ['dirs', 'shared', share.share_id, root],
    queryFn: () => api.getDirs({ scope: 'shared', share_id: share.share_id, path: root }),
    enabled: true,
  });

  function selectDir() {
    if (currentShare !== share.share_id || currentDir !== root || !!activeNote) {
      go(`/shared?share=${share.share_id}&dir=${encodeURIComponent(root)}`);
    }
  }

  return (
    <>
      <div
        className={`tree-node${currentShare === share.share_id && currentDir === root ? ' on' : ''}`}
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
        <BookOutlined />
        <span className="tree-label">{baseName(root)}</span>
        <span className={`badge ${share.level === 'edit' ? 'ok' : 'warn'}`}>
          {share.level === 'edit' ? t('可编辑') : t('只读')}
        </span>
        {share.level === 'edit' && (
          <TreeAddButton
            label={t('在「{name}」下新建笔记', { name: baseName(root) })}
            onClick={() => requestNewNote({ dir: root, shareId: share.share_id })}
          />
        )}
      </div>
      {children.data?.items.filter((child) => child.type === 'dir').map((child) =>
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
            className={`tree-node${activeNote === child.note_id ? ' on' : ''}`}
            style={{ paddingLeft: 8 + (depth + 1) * 16 }}
            onClick={() => {
              if (activeNote === child.note_id) return;
              go(
                `/shared/${child.note_id}?share=${child.share_id ?? share.share_id}&dir=${encodeURIComponent(dirName(child.path))}`,
              );
            }}
          >
            <span className="tree-caret" />
            <FileTextOutlined />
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
  const children = useQuery({
    queryKey: ['dirs', 'shared', shareId, item.path],
    queryFn: () => api.getDirs({ scope: 'shared', share_id: shareId, path: item.path }),
    enabled: true,
  });

  function selectDir() {
    if (currentShare !== shareId || currentDir !== item.path || !!activeNote) {
      go(`/shared?share=${shareId}&dir=${encodeURIComponent(item.path)}`);
    }
  }

  return (
    <>
      <div
        className={`tree-node${currentShare === shareId && currentDir === item.path ? ' on' : ''}`}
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
        <BookOutlined />
        <span className="tree-label">{item.name}</span>
        {item.level === 'edit' && (
          <TreeAddButton
            label={t('在「{name}」下新建笔记', { name: item.name })}
            onClick={() => requestNewNote({ dir: item.path, shareId })}
          />
        )}
      </div>
      {children.data?.items.filter((child) => child.type === 'dir').map((child) =>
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
            className={`tree-node${activeNote === child.note_id ? ' on' : ''}`}
            style={{ paddingLeft: 8 + (depth + 1) * 16 }}
            onClick={() => {
              if (activeNote === child.note_id) return;
              go(
                `/shared/${child.note_id}?share=${child.share_id ?? currentShare}&dir=${encodeURIComponent(dirName(child.path))}`,
              );
            }}
          >
            <span className="tree-caret" />
            <FileTextOutlined />
            <span className="tree-label">{child.title?.trim() || child.name.replace(/\.md$/, '')}</span>
          </button>
        ),
      )}
    </>
  );
}

export function TrashTree() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const location = useLocation();
  const current = new URLSearchParams(location.search).get('path') ?? '';
  const trash = useQuery({ queryKey: ['trash'], queryFn: () => api.getTrash() });

  if (trash.isLoading) {
    return <div className="tree"><div className="skeleton" style={{ width: '80%', margin: '8px 10px' }} /></div>;
  }
  const items = trash.data?.items ?? [];
  const dirs = items.filter((item) => item.type === 'dir');
  const notes = items.filter((item) => item.type === 'note');

  return (
    <div className="tree">
      <button
        type="button"
        className={`tree-node${!current ? ' on' : ''}`}
        onClick={() => navigate('/trash')}
      >
        <span className="tree-caret" />
        <DeleteOutlined />
        <span className="tree-label">{t('全部内容')}</span>
        <span className="count">{trash.data?.total ?? 0}</span>
      </button>
      {dirs.map((dir) => (
        <button
          key={dir.path}
          type="button"
          className={`tree-node${current === dir.path ? ' on' : ''}`}
          title={dir.path}
          onClick={() => navigate(`/trash?path=${encodeURIComponent(dir.path)}`)}
        >
          <span className="tree-caret" />
          <BookOutlined />
          <span className="tree-label">{dir.name}</span>
        </button>
      ))}
      {notes.map((note) => (
        <button
          key={note.note_id ?? note.path}
          type="button"
          className={`tree-node${current === note.path ? ' on' : ''}`}
          title={note.path}
          onClick={() => navigate(`/trash?path=${encodeURIComponent(note.path)}`)}
        >
          <span className="tree-caret" />
          <FileTextOutlined />
          <span className="tree-label">{note.name.replace(/\.md$/, '')}</span>
        </button>
      ))}
      {items.length === 0 && <p className="caption" style={{ padding: '8px 10px' }}>{t('回收站是空的')}</p>}
    </div>
  );
}
