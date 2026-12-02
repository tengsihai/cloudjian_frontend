import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { BookOutlined, FileAddOutlined, FolderOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';
import { requestNewNotebook, requestNewNote } from '../../lib/events';
import { formatDateTime } from '../../lib/format';
import type { NoteSummary } from '../../lib/types';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { errorText } from '../../app/ToastContext';

type HomeTab = 'recent' | 'shared';

/** 初始页：新建入口 + 最近 / 共享给我的 两个 Tab。 */
export function NotesHome({ scope, dir, shareId }: { scope: 'mine' | 'shared'; dir: string; shareId: string }) {
  const navigate = useNavigate();
  const { uiLang } = usePreferences();
  const { t } = useI18n();
  const [tab, setTab] = useState<HomeTab>(scope === 'shared' ? 'shared' : 'recent');

  const recent = useQuery({
    queryKey: ['notes', 'home', 'recent'],
    queryFn: () => api.getNotes({ all: true, include: 'snippet', sort: 'updated', page_size: 20 }),
    enabled: tab === 'recent',
  });
  const shared = useQuery({
    queryKey: ['notes', 'home', 'shared'],
    queryFn: () => api.getNotes({ scope: 'shared', include: 'snippet', sort: 'updated', page_size: 20 }),
    enabled: tab === 'shared',
  });

  const active = tab === 'recent' ? recent : shared;
  const items = (active.data?.items ?? []).slice(0, 12);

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
          <button type="button" className="home-action-card" onClick={() => requestNewNotebook(dir)}>
            <BookOutlined />
            <span className="home-action-body">
              <span className="home-action-title">{t('新建笔记本')}</span>
              <span className="home-action-desc">{t('使用笔记本整理知识')}</span>
            </span>
          </button>
        )}
      </div>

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
      ) : (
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
      )}
    </div>
  );
}
