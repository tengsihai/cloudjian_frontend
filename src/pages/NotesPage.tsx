import { useEffect, useState, type CSSProperties } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { canNavigate, onNewNote, onNewNotebook, setNavGuard } from '../lib/events';
import { errorText, useToast } from '../app/ToastContext';
import { useI18n } from '../app/useI18n';
import { Modal } from '../components/Overlays';
import { NoteEditor } from '../features/note/NoteEditor';
import { NoteListPane } from '../features/note/NoteListPane';
import { NotesHome } from '../features/note/NotesHome';
import { usePaneWidth } from '../lib/usePaneWidth';

interface NewNoteDraft {
  dir: string;
  shareId: string;
}

export function NotesPage({ scope }: { scope: 'mine' | 'shared' }) {
  const params = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const noteId = params.noteId ?? null;
  const dir = search.get('dir') ?? '';
  const shareId = search.get('share') ?? '';
  const [dirty, setDirty] = useState(false);
  const [newNote, setNewNote] = useState<NewNoteDraft | null>(null);
  const [newNotebookParent, setNewNotebookParent] = useState<string | null>(null);
  const listWidth = usePaneWidth('cloudjian.layout.list', 320, 240, 480);

  useEffect(() => {
    setDirty(false);
  }, [noteId]);

  useEffect(() => {
    if (!dirty) return undefined;
    return setNavGuard(() => window.confirm(t('当前笔记有未保存的修改，确定离开吗？')));
  }, [dirty]);

  useEffect(
    () =>
      onNewNote((detail) => {
        setNewNote({ dir: detail.dir ?? dir, shareId: detail.shareId ?? (scope === 'shared' ? shareId : '') });
      }),
    [dir, scope, shareId],
  );

  useEffect(() => onNewNotebook((target) => setNewNotebookParent(target || dir)), [dir]);

  function showCollection(categoryPath: string) {
    const query = new URLSearchParams();
    if (scope === 'shared' && shareId) query.set('share', shareId);
    if (categoryPath) query.set('dir', categoryPath);
    const suffix = query.toString();
    navigate(`/${scope === 'mine' ? 'notes' : 'shared'}${suffix ? `?${suffix}` : ''}`);
  }

  const create = useMutation({
    mutationFn: (input: { title: string; category_path: string; shareId: string }) =>
      api.createNote({
        title: input.title,
        category_path: input.category_path,
        share_id: input.shareId || undefined,
      }),
    onSuccess: (note, input) => {
      setNewNote(null);
      void queryClient.invalidateQueries({ queryKey: ['dirs'] });
      void queryClient.invalidateQueries({ queryKey: ['notes'] });
      void queryClient.invalidateQueries({ queryKey: ['shares'] });
      toast(input.shareId ? t('已在共享笔记本新建笔记') : t('笔记已创建'));
      if (!canNavigate()) {
        toast(t('笔记已创建；当前笔记尚未保存，已留在本页'));
        return;
      }
      const query = new URLSearchParams();
      if (input.shareId) query.set('share', input.shareId);
      if (note.category_path) query.set('dir', note.category_path);
      const suffix = query.toString();
      navigate(`/${input.shareId ? 'shared' : 'notes'}/${note.note_id}${suffix ? `?${suffix}` : ''}`);
    },
    onError: (err) => toast(t('新建失败：{msg}', { msg: errorText(err) }), 'error'),
  });

  const createNotebook = useMutation({
    mutationFn: (input: { name: string; path: string }) => api.createDir(input),
    onSuccess: (created) => {
      setNewNotebookParent(null);
      void queryClient.invalidateQueries({ queryKey: ['dirs'] });
      toast(t('笔记本已创建'));
      if (!canNavigate()) {
        toast(t('笔记本已创建；当前笔记尚未保存，已留在本页'));
        return;
      }
      navigate(`/notes?dir=${encodeURIComponent(created.path)}`);
    },
    onError: (err) => toast(t('新建笔记本失败：{msg}', { msg: errorText(err) }), 'error'),
  });

  const showList = !!dir;

  return (
    <div
      className={`workbench${showList ? ' three' : ''}`}
      style={showList ? ({ '--list': `${listWidth.width}px` } as CSSProperties) : undefined}
    >
      {showList && <NoteListPane scope={scope} dir={dir} shareId={shareId} activeNoteId={noteId} />}
      {showList && (
        <div
          className="pane-splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('调整笔记列表宽度')}
          onPointerDown={listWidth.startDrag}
        />
      )}
      <section className="editor-pane">
        {noteId ? (
          <NoteEditor key={noteId} noteId={noteId} onDirtyChange={setDirty} onDeleted={showCollection} />
        ) : showList ? (
          <div className="empty-state" style={{ height: '100%' }}>
            <strong>{t('从中间的列表选择一篇笔记')}</strong>
            <span className="caption">{t('或点列表右上角的 + 新建笔记。Ctrl+K 全局搜索。')}</span>
          </div>
        ) : (
          <NotesHome scope={scope} dir={dir} shareId={shareId} />
        )}
      </section>

      <NewNoteModal
        open={newNote !== null}
        initialDir={newNote?.dir ?? dir}
        busy={create.isPending}
        onClose={() => setNewNote(null)}
        onSubmit={(title, categoryPath) =>
          newNote && create.mutate({ title, category_path: categoryPath, shareId: newNote.shareId })
        }
      />
      <NewNotebookModal
        open={newNotebookParent !== null}
        initialParent={newNotebookParent ?? dir}
        busy={createNotebook.isPending}
        onClose={() => setNewNotebookParent(null)}
        onSubmit={(name, parent) => createNotebook.mutate({ name, path: parent })}
      />
    </div>
  );
}

function NewNoteModal({
  open,
  initialDir,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  initialDir: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (title: string, categoryPath: string) => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [targetDir, setTargetDir] = useState(initialDir);

  useEffect(() => {
    if (open) {
      setTitle('');
      setTargetDir(initialDir);
    }
  }, [open, initialDir]);

  const disabled = !title.trim() || busy;

  return (
    <Modal
      open={open}
      title={t('新建笔记')}
      width={480}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {t('取消')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={disabled}
            onClick={() => onSubmit(title.trim(), targetDir.trim())}
          >
            {busy ? t('创建中…') : t('创建并打开')}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <label className="label" htmlFor="new-note-title">{t('标题')}</label>
          <input
            id="new-note-title"
            className="field"
            value={title}
            autoFocus
            placeholder={t('例如：周会纪要 · 12 月第 1 周')}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !disabled) onSubmit(title.trim(), targetDir.trim());
            }}
          />
        </div>
        <div>
          <label className="label" htmlFor="new-note-dir">{t('目标笔记本')}</label>
          <input
            id="new-note-dir"
            className="field"
            value={targetDir}
            placeholder={t('留空表示根层，例如：工作/2026/Q4')}
            onChange={(event) => setTargetDir(event.target.value)}
          />
          <p className="caption" style={{ marginTop: 5 }}>{t('笔记本需已存在；不存在时请先选择或新建笔记本。')}</p>
        </div>
      </div>
    </Modal>
  );
}

function NewNotebookModal({
  open,
  initialParent,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  initialParent: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (name: string, parent: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [parent, setParent] = useState(initialParent);

  useEffect(() => {
    if (open) {
      setName('');
      setParent(initialParent);
    }
  }, [open, initialParent]);

  const disabled = !name.trim() || busy;

  return (
    <Modal
      open={open}
      title={t('新建笔记本')}
      width={480}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {t('取消')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={disabled}
            onClick={() => onSubmit(name.trim(), parent.trim())}
          >
            {busy ? t('创建中…') : t('创建笔记本')}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <label className="label" htmlFor="new-dir-name">{t('笔记本名')}</label>
          <input
            id="new-dir-name"
            className="field"
            value={name}
            autoFocus
            placeholder={t('例如：项目A')}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !disabled) onSubmit(name.trim(), parent.trim());
            }}
          />
        </div>
        <div>
          <label className="label" htmlFor="new-dir-parent">{t('父笔记本')}</label>
          <input
            id="new-dir-parent"
            className="field"
            value={parent}
            placeholder={t('留空表示根层，例如：工作/2026')}
            onChange={(event) => setParent(event.target.value)}
          />
          <p className="caption" style={{ marginTop: 5 }}>{t('父笔记本必须已存在；重名会提示已存在。')}</p>
        </div>
      </div>
    </Modal>
  );
}
