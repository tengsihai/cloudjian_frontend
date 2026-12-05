import { useEffect, useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { canNavigate, onNewNote, onNewNotebook, setNavGuard } from '../lib/events';
import { errorText, useToast } from '../app/ToastContext';
import { useI18n } from '../app/useI18n';
import { Modal } from '../components/Overlays';
import { EmptyState } from '../components/EmptyState';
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
  const [newNotebookOpen, setNewNotebookOpen] = useState(false);
  // 最小宽度按「导出笔记」选择条一行放不下时的宽度收口，避免选择条换行。
  const listWidth = usePaneWidth('cloudjian.layout.list', 340, 340, 480);

  useEffect(() => {
    setDirty(false);
  }, [noteId]);

  useEffect(() => {
    if (!dirty) return undefined;
    return setNavGuard(() => window.confirm(t('当前笔记有未保存的修改，确定离开吗？')));
  }, [dirty]);

  const create = useMutation({
    mutationFn: (input: { title: string; category_path: string; shareId: string }) =>
      api.createNote({
        title: input.title,
        category_path: input.category_path,
        share_id: input.shareId || undefined,
        content: '',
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
      navigate(`/${input.shareId ? 'shared' : 'notes'}/${note.note_id}${suffix ? `?${suffix}` : ''}`, {
        state: { editNew: true },
      });
    },
    onError: (err) => toast(t('新建失败：{msg}', { msg: errorText(err) }), 'error'),
  });

  useEffect(
    () =>
      onNewNote((detail) => {
        const targetDir = detail.dir ?? dir;
        const targetShare = detail.shareId ?? (scope === 'shared' ? shareId : '');
        // 中栏 / 笔记本行「+」已经指明了当前笔记本：直接创建，不再弹笔记本选择框。
        if (targetDir) {
          create.mutate({ title: t('无标题文档'), category_path: targetDir, shareId: targetShare });
          return;
        }
        setNewNote({ dir: '', shareId: targetShare });
      }),
    [create.mutate, dir, scope, shareId, t],
  );

  useEffect(() => onNewNotebook(() => setNewNotebookOpen(true)), []);

  function showCollection(categoryPath: string) {
    const query = new URLSearchParams();
    if (scope === 'shared' && shareId) query.set('share', shareId);
    if (categoryPath) query.set('dir', categoryPath);
    const suffix = query.toString();
    navigate(`/${scope === 'mine' ? 'notes' : 'shared'}${suffix ? `?${suffix}` : ''}`);
  }

  const createNotebook = useMutation({
    mutationFn: (input: { name: string; path: string }) => api.createDir(input),
    onSuccess: (created) => {
      setNewNotebookOpen(false);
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
      <section className={`editor-pane${noteId ? ' has-note' : ''}`}>
        {noteId ? (
          <NoteEditor key={noteId} noteId={noteId} onDirtyChange={setDirty} onDeleted={showCollection} />
        ) : showList ? (
          <div style={{ display: 'grid', height: '100%', placeItems: 'center' }}>
            <EmptyState
              title={t('从中间的列表选择一篇笔记')}
              hint={t('或点列表右上角的 + 新建笔记。Ctrl+K 全局搜索。')}
            />
          </div>
        ) : (
          <NotesHome scope={scope} dir={dir} shareId={shareId} />
        )}
      </section>

      <NewNoteModal
        open={newNote !== null}
        scope={scope}
        shareId={newNote?.shareId ?? ''}
        initialDir={newNote?.dir ?? dir}
        busy={create.isPending}
        onClose={() => setNewNote(null)}
        onSubmit={(categoryPath) =>
          newNote &&
          create.mutate({
            title: t('无标题文档'),
            category_path: categoryPath,
            shareId: newNote.shareId,
          })
        }
      />
      <NewNotebookModal
        open={newNotebookOpen}
        busy={createNotebook.isPending}
        onClose={() => setNewNotebookOpen(false)}
        onSubmit={(name) => createNotebook.mutate({ name, path: '' })}
      />
    </div>
  );
}

function NewNoteModal({
  open,
  scope,
  shareId,
  initialDir,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  scope: 'mine' | 'shared';
  shareId: string;
  initialDir: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (categoryPath: string) => void;
}) {
  const { t } = useI18n();
  const [targetDir, setTargetDir] = useState(initialDir);

  const dirs = useQuery({
    queryKey: ['dirs', 'new-note', scope, shareId],
    queryFn: () =>
      api.getDirs({
        scope,
        share_id: shareId || undefined,
        path: '',
        depth: 3,
        sort: 'name',
        sort_dir: 'asc',
      }),
    enabled: open,
    staleTime: 0,
  });
  const notebooks = (dirs.data?.items ?? []).filter((item) => item.type === 'dir');

  useEffect(() => {
    if (!open) return;
    // 默认选中当前笔记本；当前是根层时选第一个笔记本，没有笔记本则留在根层。
    if (initialDir) setTargetDir(initialDir);
    else setTargetDir('');
  }, [open, initialDir]);

  useEffect(() => {
    if (open && !targetDir && notebooks.length) setTargetDir(notebooks[0].path);
  }, [open, notebooks, targetDir]);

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
            disabled={busy}
            onClick={() => onSubmit(targetDir)}
          >
            {busy ? t('创建中…') : t('创建并打开')}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 10 }}>
        <span className="label">{t('选择一个笔记本')}</span>
        {dirs.isLoading ? (
          <div className="skeleton" style={{ height: 36 }} />
        ) : notebooks.length ? (
          <div className="new-note-dirs" role="listbox" aria-label={t('选择一个笔记本')}>
            {notebooks.map((item) => (
              <button
                key={item.path}
                type="button"
                role="option"
                aria-selected={targetDir === item.path}
                className={`new-note-dir${targetDir === item.path ? ' on' : ''}`}
                onClick={() => setTargetDir(item.path)}
              >
                <span className="new-note-dir-check">{targetDir === item.path ? '✓' : ''}</span>
                <span className="new-note-dir-text">{item.path}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="new-note-dirs">
            <button
              type="button"
              role="option"
              aria-selected={targetDir === ''}
              className={`new-note-dir${targetDir === '' ? ' on' : ''}`}
              onClick={() => setTargetDir('')}
            >
              <span className="new-note-dir-check">{targetDir === '' ? '✓' : ''}</span>
              <span className="new-note-dir-text">{t('未分类（根层）')}</span>
            </button>
          </div>
        )}
        <p className="caption">{t('新笔记先叫「无标题文档」；打开后光标在标题上，正文会自动生成「# 标题」。')}</p>
      </div>
    </Modal>
  );
}

function NewNotebookModal({
  open,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');

  useEffect(() => {
    if (open) setName('');
  }, [open]);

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
            onClick={() => onSubmit(name.trim())}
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
              if (event.key === 'Enter' && !disabled) onSubmit(name.trim());
            }}
          />
        </div>
      </div>
    </Modal>
  );
}
