import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Dropdown, Table, Tooltip } from 'antd';
import type { MenuProps, TableColumnsType } from 'antd';
import {
  AppstoreOutlined,
  BookOutlined,
  FileAddOutlined,
  FolderOutlined,
  MoreOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { api } from '../../lib/api';
import { requestNewNotebook, requestNewNote } from '../../lib/events';
import { formatDateTime } from '../../lib/format';
import type { NoteSummary } from '../../lib/types';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { errorText } from '../../app/ToastContext';
import { TransferNoteModal } from './TransferNoteModal';

type HomeTab = 'recent' | 'shared';
type HomeView = 'card' | 'list';

const VIEW_KEY = 'cloudjian.home.view';

function readView(): HomeView {
  return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'card';
}

/** 初始页：新建入口 + 最近 / 共享给我的 两个 Tab，支持卡片与列表两种视图。 */
export function NotesHome({ scope, dir, shareId }: { scope: 'mine' | 'shared'; dir: string; shareId: string }) {
  const navigate = useNavigate();
  const { uiLang } = usePreferences();
  const { t } = useI18n();
  const [tab, setTab] = useState<HomeTab>(scope === 'shared' ? 'shared' : 'recent');
  const [view, setView] = useState<HomeView>(readView);
  const [transfer, setTransfer] = useState<{ mode: 'move' | 'copy'; note: NoteSummary } | null>(null);

  const recent = useQuery({
    queryKey: ['notes', 'home', 'recent'],
    queryFn: () => api.getNotes({ all: true, include: 'snippet', sort: 'updated', sort_dir: 'desc', page_size: 50 }),
    enabled: tab === 'recent',
  });
  const shared = useQuery({
    queryKey: ['notes', 'home', 'shared'],
    queryFn: () =>
      api.getNotes({ scope: 'shared', include: 'snippet', sort: 'updated', sort_dir: 'desc', page_size: 50 }),
    enabled: tab === 'shared',
  });

  const active = tab === 'recent' ? recent : shared;
  const items = (active.data?.items ?? []).slice(0, view === 'card' ? 12 : 50);

  function changeView(next: HomeView) {
    localStorage.setItem(VIEW_KEY, next);
    setView(next);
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
    const items: MenuProps['items'] = [{ key: 'open', label: t('打开') }];
    if (item.level === 'owner') {
      items.push(
        { type: 'divider' },
        { key: 'move', label: t('移动到其他笔记本') },
        { key: 'copy', label: t('复制到其他笔记本') },
      );
    }
    return {
      items,
      onClick: ({ key }) => {
        if (key === 'open') open(item);
        if (key === 'move' || key === 'copy') setTransfer({ mode: key, note: item });
      },
    };
  }

  const columns: TableColumnsType<NoteSummary> = [
    {
      title: t('笔记名'),
      dataIndex: 'title',
      render: (_value, item) => (
        <b style={{ fontWeight: 500 }}>{item.title || t('未命名笔记')}</b>
      ),
    },
    {
      title: t('笔记本名'),
      dataIndex: 'category_path',
      width: 220,
      render: (_value, item) => (
        <span className="caption">
          {item.category_path || t('未分类')}
          {item.level !== 'owner' && item.owner_name ? ` · ${item.owner_name}` : ''}
        </span>
      ),
    },
    {
      title: t('更新时间'),
      dataIndex: 'updated_at',
      width: 180,
      render: (value: number) => <span className="caption">{formatDateTime(value, uiLang)}</span>,
    },
    {
      title: '',
      key: 'actions',
      width: 56,
      render: (_value, item) => (
        <Dropdown menu={rowMenu(item)} trigger={['click']} placement="bottomRight">
          <button
            type="button"
            className="icon-btn"
            aria-label={t('更多操作')}
            onClick={(event) => event.stopPropagation()}
          >
            <MoreOutlined />
          </button>
        </Dropdown>
      ),
    },
  ];

  return (
    <div className="notes-home">
      <div className="home-actions">
        <button
          type="button"
          className="home-action-card"
          onClick={() => requestNewNote({ dir, shareId: scope === 'shared' ? shareId : undefined })}
        >
          <FileAddOutlined />
          <span className="home-action-body">
            <span className="home-action-title">{t('新建笔记')}</span>
            <span className="home-action-desc">{t('随时记录灵感')}</span>
          </span>
        </button>
        {scope === 'mine' && (
          <button type="button" className="home-action-card" onClick={() => requestNewNotebook()}>
            <BookOutlined />
            <span className="home-action-body">
              <span className="home-action-title">{t('新建笔记本')}</span>
              <span className="home-action-desc">{t('使用笔记本整理知识')}</span>
            </span>
          </button>
        )}
      </div>

      <div className="home-tabbar">
        <div className="home-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'recent'}
            className={tab === 'recent' ? 'on' : ''}
            onClick={() => setTab('recent')}
          >
            {t('最近')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'shared'}
            className={tab === 'shared' ? 'on' : ''}
            onClick={() => setTab('shared')}
          >
            {t('共享给我的')}
          </button>
        </div>
        <span className="sp" />
        <div className="seg view-seg" role="group" aria-label={t('显示方式')}>
          <Tooltip title={t('卡片显示')}>
            <button
              type="button"
              className={view === 'card' ? 'on' : ''}
              aria-label={t('卡片显示')}
              aria-pressed={view === 'card'}
              onClick={() => changeView('card')}
            >
              <AppstoreOutlined />
            </button>
          </Tooltip>
          <Tooltip title={t('列表显示')}>
            <button
              type="button"
              className={view === 'list' ? 'on' : ''}
              aria-label={t('列表显示')}
              aria-pressed={view === 'list'}
              onClick={() => changeView('list')}
            >
              <UnorderedListOutlined />
            </button>
          </Tooltip>
        </div>
      </div>

      {active.isLoading ? (
        <div className="note-cards">
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="note-card">
              <div className="skeleton" style={{ width: '62%', height: 18 }} />
              <div className="skeleton" style={{ width: '100%', height: 14, marginTop: 10 }} />
              <div className="skeleton" style={{ width: '80%', height: 14, marginTop: 6 }} />
            </div>
          ))}
        </div>
      ) : active.isError ? (
        <div className="empty-state" style={{ height: 260 }}>
          <strong>{t('加载失败')}</strong>
          <span className="caption">{errorText(active.error)}</span>
        </div>
      ) : items.length === 0 ? (
        <div className="empty-state" style={{ height: 260 }}>
          <FolderOutlined style={{ fontSize: 40, color: 'var(--accent)' }} />
          <strong>{tab === 'recent' ? t('还没有笔记') : t('还没有共享给你的笔记')}</strong>
          <span className="caption">{tab === 'recent' ? t('点右上角「新建笔记」开始。') : t('同事共享后会出现在这里。')}</span>
        </div>
      ) : view === 'card' ? (
        <div className="note-cards">
          {items.map((item) => (
            <button key={item.note_id} type="button" className="note-card" onClick={() => open(item)}>
              <b>{item.title || t('未命名笔记')}</b>
              <span className="snippet">{item.snippet || t('（暂无内容）')}</span>
              <span className="meta">
                <span>{formatDateTime(item.updated_at, uiLang)}</span>
                {item.level !== 'owner' && item.owner_name && <span>· {item.owner_name} {t('共享')}</span>}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <Table
          rowKey="note_id"
          className="note-table"
          columns={columns}
          dataSource={items}
          pagination={false}
          size="middle"
          onRow={(item) => ({
            onClick: () => open(item),
            style: { cursor: 'pointer' },
          })}
          locale={{ emptyText: t('还没有笔记') }}
        />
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
