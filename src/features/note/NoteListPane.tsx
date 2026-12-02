import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { FileAddOutlined, FolderAddOutlined, FolderOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';
import { requestNewNotebook, requestNewNote } from '../../lib/events';
import { formatDateTime } from '../../lib/format';
import { baseName } from '../../lib/paths';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { errorText } from '../../app/ToastContext';

/** 三栏中的中栏：当前笔记本下的笔记列表。 */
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
  const notes = useQuery({
    queryKey: ['notes', 'pane', scope, dir, shareId],
    queryFn: () =>
      scope === 'shared'
        ? api.getNotes({ scope: 'shared', include: 'snippet', sort: 'updated', page_size: 20 })
        : api.getNotes({ category_path: dir, include: 'snippet', sort: 'updated', page_size: 20 }),
  });

  const items = (notes.data?.items ?? []).filter((item) => {
    if (scope !== 'shared') return true;
    if (shareId && item.share_id !== shareId) return false;
    return item.category_path === dir;
  });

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
          <FolderOutlined />
          <b>{baseName(dir) || t('共享笔记本')}</b>
        </div>
        {scope === 'mine' && (
          <button
            type="button"
            className="icon-btn"
            title={t('在当前笔记本新建子笔记本')}
            aria-label={t('在当前笔记本新建子笔记本')}
            onClick={() => requestNewNotebook(dir)}
          >
            <FolderAddOutlined />
          </button>
        )}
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
            <button
              key={item.note_id}
              type="button"
              className={`note-row${activeNoteId === item.note_id ? ' on' : ''}`}
              onClick={() => open(item.note_id)}
            >
              <span className="t">{item.title || t('未命名笔记')}</span>
              <span className="snippet">{item.snippet || t('（暂无内容）')}</span>
              <span className="m">{formatDateTime(item.updated_at, uiLang)}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
