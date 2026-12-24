import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Dropdown, IconButton, Tooltip } from '../../ui';
import type { MenuProps } from '../../ui';
import { Ellipsis, FileText, List, Notebook, Plus, LayoutGrid, UserRound } from 'lucide-react';
import { api } from '../../lib/api';
import { requestNewNotebook, requestNewNote } from '../../lib/events';
import { formatDateTime } from '../../lib/format';
import { sharedLocation } from '../../lib/paths';
import type { NoteSummary } from '../../lib/types';
import { useAuth } from '../../app/AuthContext';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { listLocalNotes } from '../../lib/localNotes';
import { warmNoteOpen } from '../../lib/notePrefetch';
import { storageGet, storageSet } from '../../lib/storage';
import { usePendingNoteDeleteIds } from '../../app/usePendingNoteDelete';
import { errorText } from '../../app/ToastContext';
import { EmptyState } from '../../components/EmptyState';
import { TransferNoteModal } from './TransferNoteModal';

type HomeTab = 'recent' | 'shared';
type HomeView = 'card' | 'list';

const VIEW_KEY = 'cloudjian.home.view';

/** 桌面端默认进入列表：Apple Notes 的打开方式，而不是仪表盘卡片墙。 */
function readView(): HomeView {
  return storageGet(VIEW_KEY) === 'card' ? 'card' : 'list';
}

/** 入口位置：自己的笔记用 notebook 路径；共享条目只用 relative_path + share_root_name。 */
function noteLocation(item: NoteSummary, t: (zh: string) => string) {
  if (item.level === 'owner') return item.category_path || t('未分类');
  return sharedLocation(item.relative_path, item.share_root_name, t('共享笔记')) || t('未分类');
}

/** 初始页：最近 / 共享给我的，列表与画廊两种视图。 */
export function NotesHome({ scope, dir }: { scope: 'mine' | 'shared'; dir: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { uiLang } = usePreferences();
  const { session } = useAuth();
  const userUuid = session?.user.user_uuid ?? '';
  const pendingDeleteIds = usePendingNoteDeleteIds();
  const { t } = useI18n();
  const [tab, setTab] = useState<HomeTab>(scope === 'shared' ? 'shared' : 'recent');
  const [view, setView] = useState<HomeView>(readView);
  const [transfer, setTransfer] = useState<{ mode: 'move' | 'copy'; note: NoteSummary } | null>(null);
  const localDrafts = scope === 'mine' ? listLocalNotes(userUuid) : [];
  // 「共享给我」只有共享内容，不提供「最近」。
  const activeTab: HomeTab = scope === 'shared' ? 'shared' : tab;

  // 列表视图不展示正文摘要：仅在画廊视图请求 include=snippet，避免首页默认
  // 触发整页逐篇回读 S3；列表视图只读索引行。
  const includeSnippet = view === 'card';
  const recent = useQuery({
    queryKey: ['notes', 'home', 'recent', view],
    queryFn: ({ signal }) =>
      api.getNotes(
        {
          all: true,
          ...(includeSnippet ? { include: 'snippet' as const } : {}),
          sort: 'updated',
          sort_dir: 'desc',
          page_size: 50,
        },
        { signal },
      ),
    enabled: activeTab === 'recent',
  });
  const shared = useQuery({
    queryKey: ['notes', 'home', 'shared', view],
    queryFn: ({ signal }) =>
      api.getNotes(
        {
          scope: 'shared',
          ...(includeSnippet ? { include: 'snippet' as const } : {}),
          sort: 'updated',
          sort_dir: 'desc',
          page_size: 50,
        },
        { signal },
      ),
    enabled: activeTab === 'shared',
  });

  const active = activeTab === 'recent' ? recent : shared;
  const items = (active.data?.items ?? [])
    .filter((item) => !pendingDeleteIds.has(item.note_id))
    .slice(0, view === 'card' ? 24 : 50);

  function changeView(next: HomeView) {
    storageSet(VIEW_KEY, next);
    setView(next);
  }

  function warm(item: NoteSummary) {
    warmNoteOpen(queryClient, item.note_id);
  }

  function open(item: NoteSummary) {
    if (item.level === 'owner') {
      const query = item.category_path ? `?dir=${encodeURIComponent(item.category_path)}` : '';
      navigate(`/notes/${item.note_id}${query}`);
      return;
    }
    const query = new URLSearchParams();
    if (item.share_id) query.set('share', item.share_id);
    if (item.relative_path) query.set('dir', item.category_path);
    const suffix = query.toString();
    navigate(`/shared/${item.note_id}${suffix ? `?${suffix}` : ''}`);
  }

  function rowMenu(item: NoteSummary): MenuProps {
    const menuItems: MenuProps['items'] = [{ key: 'open', label: t('打开') }];
    if (item.level === 'owner') {
      menuItems.push(
        { type: 'divider' },
        { key: 'move', label: t('移动到其他笔记本') },
        { key: 'copy', label: t('复制到其他笔记本') },
      );
    }
    return {
      items: menuItems,
      onClick: ({ key, domEvent }) => {
        domEvent.stopPropagation();
        if (key === 'open') open(item);
        if (key === 'move' || key === 'copy') setTransfer({ mode: key, note: item });
      },
    };
  }

  return (
    <div className="library">
      <header className="library-head">
        <div className="library-title">
          <h1>{scope === 'shared' ? t('共享给我') : t('笔记')}</h1>
        </div>
      </header>

      {scope === 'mine' && (
        <div className="quick-actions">
          <button
            type="button"
            className="quick-action"
            onClick={() => requestNewNote({ dir })}
          >
            <span className="quick-action-icon">
              <Plus size={18} />
            </span>
            <span className="quick-action-text">
              <b>{t('新建笔记')}</b>
              <small>{t('随时记录灵感')}</small>
            </span>
          </button>
          <button type="button" className="quick-action" onClick={() => requestNewNotebook()}>
            <span className="quick-action-icon">
              <Notebook size={18} />
            </span>
            <span className="quick-action-text">
              <b>{t('新建笔记本')}</b>
              <small>{t('使用笔记本整理知识')}</small>
            </span>
          </button>
        </div>
      )}

      {localDrafts.length > 0 && (
        <div className="local-drafts">
          <span className="caption">{t('本地草稿')}</span>
          <div className="local-draft-list">
            {localDrafts.slice(0, 5).map((draft) => (
              <button
                key={draft.note_id}
                type="button"
                className="local-draft-item"
                onClick={() => {
                  const query = new URLSearchParams();
                  if (draft.share_id) query.set('share', draft.share_id);
                  if (draft.category_path) query.set('dir', draft.category_path);
                  const suffix = query.toString();
                  navigate(`/${draft.share_id ? 'shared' : 'notes'}/${draft.note_id}${suffix ? `?${suffix}` : ''}`);
                }}
              >
                <b>{draft.title.trim() || t('无标题文档')}</b>
                <span>{formatDateTime(draft.updated_at, uiLang)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="library-bar">
        {scope === 'mine' && (
          <div className="home-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'recent'}
              className={activeTab === 'recent' ? 'on' : ''}
              onClick={() => setTab('recent')}
            >
              {t('最近')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'shared'}
              className={activeTab === 'shared' ? 'on' : ''}
              onClick={() => setTab('shared')}
            >
              {t('共享给我的')}
            </button>
          </div>
        )}
        <span className="sp" />
        {!active.isLoading && !active.isError && (
          <span className="caption num">{t('{count} 篇', { count: items.length })}</span>
        )}
        <div className="seg view-seg" role="group" aria-label={t('显示方式')}>
          <Tooltip title={t('画廊显示')} placement="bottom">
            <button
              type="button"
              className={view === 'card' ? 'on' : ''}
              aria-label={t('画廊显示')}
              aria-pressed={view === 'card'}
              onClick={() => changeView('card')}
            >
              <LayoutGrid size={15} />
            </button>
          </Tooltip>
          <Tooltip title={t('列表显示')} placement="bottom">
            <button
              type="button"
              className={view === 'list' ? 'on' : ''}
              aria-label={t('列表显示')}
              aria-pressed={view === 'list'}
              onClick={() => changeView('list')}
            >
              <List size={15} />
            </button>
          </Tooltip>
        </div>
      </div>

      {active.isLoading ? (
        <div className={view === 'card' ? 'note-gallery' : 'note-rows'}>
          {[0, 1, 2, 3, 4].map((key) => (
            <div key={key} className={view === 'card' ? 'note-tile' : 'note-row-lg'}>
              <div className="skeleton" style={{ width: '46%', height: 16 }} />
              {view === 'card' && (
                <>
                  <div className="skeleton" style={{ width: '100%', height: 12, marginTop: 10 }} />
                  <div className="skeleton" style={{ width: '72%', height: 12, marginTop: 6 }} />
                </>
              )}
            </div>
          ))}
        </div>
      ) : active.isError ? (
        <EmptyState title={t('加载失败')} hint={errorText(active.error)} />
      ) : items.length === 0 ? (
        <EmptyState
          title={activeTab === 'recent' ? t('还没有笔记') : t('还没有共享给你的笔记')}
          hint={activeTab === 'recent' ? t('点右上角「新建笔记」开始。') : undefined}
        />
      ) : view === 'card' ? (
        <div className="note-gallery">
          {items.map((item) => (
            <button
              key={item.note_id}
              type="button"
              className="note-tile"
              onClick={() => open(item)}
              onPointerEnter={() => warm(item)}
              onPointerDown={() => warm(item)}
              onFocus={() => warm(item)}
            >
              <span className="note-tile-icon">
                <FileText size={18} />
              </span>
              <b>{item.title || t('未命名笔记')}</b>
              <span className="snippet">{item.snippet || t('（暂无内容）')}</span>
              {item.level !== 'owner' && item.owner_name && (
                <span className="note-tile-owner">
                  <UserRound size={12} aria-hidden />
                  <span>{item.owner_name}</span>
                </span>
              )}
              <span className="meta">
                <span>{noteLocation(item, t)}</span>
                <span>{formatDateTime(item.updated_at, uiLang)}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="note-rows" role="list">
          {items.map((item) => (
            <div
              key={item.note_id}
              className="note-row-lg"
              role="button"
              tabIndex={0}
              onClick={() => open(item)}
              onPointerEnter={() => warm(item)}
              onPointerDown={() => warm(item)}
              onFocus={() => warm(item)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  open(item);
                }
              }}
            >
              <div className="note-row-text">
                <b>{item.title || t('未命名笔记')}</b>
              </div>
              <div className="note-row-side">
                <span>
                  {noteLocation(item, t)}
                  {item.level !== 'owner' && item.owner_name ? ` · ${item.owner_name}` : ''}
                </span>
                <span className="num">{formatDateTime(item.updated_at, uiLang)}</span>
              </div>
              <Tooltip title={t('更多操作')}>
                <span>
                  <Dropdown menu={rowMenu(item)} trigger={['click']} placement="bottomRight">
                    <IconButton
                      label={t('更多操作')}
                      className="note-more"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Ellipsis size={16} />
                    </IconButton>
                  </Dropdown>
                </span>
              </Tooltip>
            </div>
          ))}
        </div>
      )}

      <TransferNoteModal
        open={transfer !== null}
        mode={transfer?.mode ?? 'move'}
        note={transfer?.note ?? null}
        onClose={() => setTransfer(null)}
      />
    </div>
  );
}
