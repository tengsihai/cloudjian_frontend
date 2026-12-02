import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Dropdown, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import {
  BookOutlined,
  FileAddOutlined,
  MoreOutlined,
  SortAscendingOutlined,
} from '@ant-design/icons';
import { api } from '../../lib/api';
import { requestNewNote } from '../../lib/events';
import { formatDateTime } from '../../lib/format';
import { baseName } from '../../lib/paths';
import type { NoteSummary } from '../../lib/types';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { errorText } from '../../app/ToastContext';
import { TransferNoteModal } from './TransferNoteModal';

type NoteSortKey = 'name' | 'created' | 'updated';
type SortDir = 'asc' | 'desc';

const SORT_KEY = 'cloudjian.sort.notes';
const SORT_DIR_KEY = 'cloudjian.sort.notes.dir';

function readSort(): { sort: NoteSortKey; sortDir: SortDir } {
  const sort = localStorage.getItem(SORT_KEY);
  const dir = localStorage.getItem(SORT_DIR_KEY);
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
  const [sortState, setSortState] = useState(readSort);
  const { sort, sortDir } = sortState;
  const [transfer, setTransfer] = useState<{ mode: 'move' | 'copy'; note: NoteSummary } | null>(null);

  const notes = useQuery({
    queryKey: ['notes', 'pane', scope, dir, shareId, sort, sortDir],
    queryFn: () =>
      scope === 'shared'
        ? api.getNotes({
            scope: 'shared',
            sort: apiSort(sort),
            sort_dir: sortDir,
            page_size: 100,
          })
        : api.getNotes({
            category_path: dir,
            sort: apiSort(sort),
            sort_dir: sortDir,
            page_size: 100,
          }),
  });

  const items = (notes.data?.items ?? []).filter((item) => {
    if (scope !== 'shared') return true;
    if (shareId && item.share_id !== shareId) return false;
    return item.category_path === dir;
  });

  function changeSort(key: NoteSortKey, direction: SortDir) {
    localStorage.setItem(SORT_KEY, key);
    localStorage.setItem(SORT_DIR_KEY, direction);
    setSortState({ sort: key, sortDir: direction });
  }

  const sortMenu: MenuProps = {
    items: [
      { key: 'name:asc', label: sort === 'name' && sortDir === 'asc' ? `✓ ${t('名称 A → Z')}` : t('名称 A → Z') },
      { key: 'name:desc', label: sort === 'name' && sortDir === 'desc' ? `✓ ${t('名称 Z → A')}` : t('名称 Z → A') },
      { type: 'divider' },
      {
        key: 'created:desc',
        label: sort === 'created' && sortDir === 'desc' ? `✓ ${t('创建时间：新 → 旧')}` : t('创建时间：新 → 旧'),
      },
      {
        key: 'created:asc',
        label: sort === 'created' && sortDir === 'asc' ? `✓ ${t('创建时间：旧 → 新')}` : t('创建时间：旧 → 新'),
      },
      {
        key: 'updated:desc',
        label: sort === 'updated' && sortDir === 'desc' ? `✓ ${t('更新时间：新 → 旧')}` : t('更新时间：新 → 旧'),
      },
      {
        key: 'updated:asc',
        label: sort === 'updated' && sortDir === 'asc' ? `✓ ${t('更新时间：旧 → 新')}` : t('更新时间：旧 → 新'),
      },
    ],
    onClick: ({ key }) => {
      const [nextSort, nextDir] = key.split(':') as [NoteSortKey, SortDir];
      changeSort(nextSort, nextDir);
    },
  };

  function open(noteId: string) {
    const query = new URLSearchParams();
    if (scope === 'shared') {
      if (shareId) query.set('share', shareId);
      query.set('dir', dir);
      navigate(`/shared/${noteId}?${query.toString()}`);
      return;
    }
    navigate(`/notes/${noteId}?dir=${encodeURIComponent(dir)}`);
  }

  return (
    <div className="note-list-pane">
      <div className="note-list-head">
        <div className="note-list-title" title={dir}>
          <BookOutlined />
          <b>{baseName(dir) || t('共享笔记本')}</b>
        </div>
        <span className="sp" />
        <Tooltip title={t('笔记排序')}>
          <Dropdown menu={sortMenu} trigger={['click']} placement="bottomRight">
            <button type="button" className="icon-btn" aria-label={t('笔记排序')}>
              <SortAscendingOutlined />
            </button>
          </Dropdown>
        </Tooltip>
        <button
          type="button"
          className="icon-btn"
          title={t('在当前笔记本新建笔记')}
          aria-label={t('在当前笔记本新建笔记')}
          onClick={() => requestNewNote({ dir, shareId: scope === 'shared' ? shareId : undefined })}
        >
          <FileAddOutlined />
        </button>
      </div>

      <div className="note-list-body">
        {notes.isLoading ? (
          <div style={{ padding: 12 }}>
            <div className="skeleton" style={{ width: '80%', height: 16 }} />
            <div className="skeleton" style={{ width: '60%', height: 16, marginTop: 8 }} />
          </div>
        ) : notes.isError ? (
          <p className="caption" style={{ padding: 12 }}>{errorText(notes.error)}</p>
        ) : items.length === 0 ? (
          <p className="caption" style={{ padding: 12 }}>{t('这个笔记本还没有笔记')}</p>
        ) : (
          items.map((item) => (
            <div
              key={item.note_id}
              role="button"
              tabIndex={0}
              className={`note-row${activeNoteId === item.note_id ? ' on' : ''}`}
              onClick={() => open(item.note_id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') open(item.note_id);
              }}
            >
              <span className="t">{item.title || t('未命名笔记')}</span>
              <span className="m">
                <span>{formatDateTime(item.updated_at, uiLang)}</span>
                {item.level !== 'owner' && item.owner_name && <span>· {item.owner_name}</span>}
                {item.level === 'owner' && (
                  <Dropdown
                    trigger={['click']}
                    placement="bottomRight"
                    menu={{
                      items: [
                        { key: 'move', label: t('移动到其他笔记本') },
                        { key: 'copy', label: t('复制到其他笔记本') },
                      ],
                      onClick: ({ key, domEvent }) => {
                        domEvent.stopPropagation();
                        setTransfer({ mode: key === 'move' ? 'move' : 'copy', note: item });
                      },
                    }}
                  >
                    <button
                      type="button"
                      className="note-row-more"
                      aria-label={t('更多操作')}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <MoreOutlined />
                    </button>
                  </Dropdown>
                )}
              </span>
            </div>
          ))
        )}
      </div>

      <TransferNoteModal
        open={transfer !== null}
        mode={transfer?.mode ?? 'move'}
        note={transfer?.note ?? null}
        onClose={() => setTransfer(null)}
      />
    </div>
  );
}
