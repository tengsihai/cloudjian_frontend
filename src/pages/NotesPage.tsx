import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { api } from '../lib/api';
import { canNavigate, onNewNote, onNewNotebook, setNavGuard } from '../lib/events';
import { useAuth } from '../app/AuthContext';
import { usePendingNoteDeleteIds } from '../app/usePendingNoteDelete';
import { errorText, useToast } from '../app/ToastContext';
import { useI18n } from '../app/useI18n';
import { Modal } from '../components/Overlays';
import { Button } from '../ui';
import { Input } from 'vitrea-ui/form';
import { EmptyState } from '../components/EmptyState';
import { NoteListPane } from '../features/note/NoteListPane';
import { NotesHome } from '../features/note/NotesHome';
import { createLocalNote, isLocalNoteId } from '../lib/localNotes';
import { prefetchNote } from '../lib/notePrefetch';
import { usePaneWidth } from '../lib/usePaneWidth';

// CodeMirror / KaTeX / 实时预览体积较大，只在真正打开笔记时加载。
const NoteEditor = lazy(() => import('../features/note/NoteEditor').then((m) => ({ default: m.NoteEditor })));

interface NewNoteDraft {
  dir: string;
  shareId: string;
}

export function NotesPage({ scope }: { scope: 'mine' | 'shared' }) {
  const params = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const { session } = useAuth();
  const userUuid = session?.user.user_uuid ?? '';
  const pendingDeleteIds = usePendingNoteDeleteIds();
  const noteId = params.noteId ?? null;
  // 本地新笔记首次保存后 URL 从 local-* 换成真实 id：沿用原来的 key 保持编辑器实例，
  // 避免重挂载导致正在输入的内容丢失或焦点被抢回标题。
  const savedLocalId = (location.state as { savedLocalId?: string } | null)?.savedLocalId;
  const editorKey = noteId && !isLocalNoteId(noteId) && savedLocalId ? savedLocalId : noteId;
  const dir = search.get('dir') ?? '';
  const shareId = search.get('share') ?? '';
  const [dirty, setDirty] = useState(false);
  const [newNote, setNewNote] = useState<NewNoteDraft | null>(null);
  const [newNotebookOpen, setNewNotebookOpen] = useState(false);
  // 中栏只放标题与时间，最小宽度收到 260px；默认 300px，给编辑区更多空间。
  const listWidth = usePaneWidth('cloudjian.layout.list', 300, 260, 480);

  useEffect(() => {
    document.documentElement.style.setProperty('--list', `${listWidth.width}px`);
  }, [listWidth.width]);

  useEffect(() => {
    setDirty(false);
  }, [noteId]);

  // 详情请求与 NoteEditor 懒加载并行，避免串行等待：编辑器挂载时可直接命中缓存。
  useEffect(() => {
    prefetchNote(queryClient, noteId);
  }, [noteId, queryClient]);

  useEffect(() => {
    if (!dirty) return undefined;
    return setNavGuard(() => window.confirm(t('当前笔记有未保存的修改，确定离开吗？')));
  }, [dirty]);

  function startLocalNote(categoryPath: string, share: string) {
    if (!canNavigate()) return;
    const draft = createLocalNote(userUuid, categoryPath, share || null);
    const query = new URLSearchParams();
    if (share) query.set('share', share);
    if (categoryPath) query.set('dir', categoryPath);
    const suffix = query.toString();
    navigate(`/${share ? 'shared' : 'notes'}/${draft.note_id}${suffix ? `?${suffix}` : ''}`, {
      state: { editNew: true },
    });
  }

  useEffect(
    () =>
      onNewNote((detail) => {
        const targetDir = detail.dir ?? dir;
        const targetShare = detail.shareId ?? (scope === 'shared' ? shareId : '');
        // 新笔记先只在浏览器本地创建；输入标题或手动保存时才写后端。
        if (targetDir) {
          startLocalNote(targetDir, targetShare);
          return;
        }
        setNewNote({ dir: '', shareId: targetShare });
      }),
    [dir, scope, shareId],
  );

  useEffect(() => onNewNotebook(() => setNewNotebookOpen(true)), []);

  function showCollection(categoryPath: string) {
    const query = new URLSearchParams();
    if (scope === 'shared' && shareId) query.set('share', shareId);
    if (categoryPath) query.set('dir', categoryPath);
    const suffix = query.toString();
    navigate(`/${scope === 'mine' ? 'notes' : 'shared'}${suffix ? `?${suffix}` : ''}`);
  }

  // 刷新或重新打开页面时若停留在待同步删除的笔记直链上，直接回到列表并让后台继续同步。
  useEffect(() => {
    if (!noteId || isLocalNoteId(noteId) || !pendingDeleteIds.has(noteId)) return;
    const query = new URLSearchParams();
    if (scope === 'shared' && shareId) query.set('share', shareId);
    if (dir) query.set('dir', dir);
    const suffix = query.toString();
    navigate(`/${scope === 'mine' ? 'notes' : 'shared'}${suffix ? `?${suffix}` : ''}`);
  }, [noteId, dir, shareId, scope, pendingDeleteIds, navigate]);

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
          <Suspense
            fallback={
              <div className="editor-loading" role="status" aria-live="polite">
                <div className="skeleton" style={{ width: '62%', height: 30 }} />
                <div className="skeleton" style={{ width: '38%', height: 14, marginTop: 14 }} />
                <div className="skeleton" style={{ width: '100%', height: 260, marginTop: 30 }} />
              </div>
            }
          >
            <NoteEditor key={`${userUuid}:${editorKey}`} noteId={noteId} onDirtyChange={setDirty} onDeleted={showCollection} />
          </Suspense>
        ) : showList ? (
          <div style={{ display: 'grid', height: '100%', placeItems: 'center' }}>
            <EmptyState
              title={t('从中间的列表选择一篇笔记')}
              hint={t('或点列表右上角的 + 新建笔记。Ctrl+K 全局搜索。')}
            />
          </div>
        ) : (
          <NotesHome scope={scope} dir={dir} />
        )}
      </section>

      <NewNoteModal
        open={newNote !== null}
        scope={scope}
        shareId={newNote?.shareId ?? ''}
        initialDir={newNote?.dir ?? dir}
        busy={false}
        onClose={() => setNewNote(null)}
        onSubmit={(categoryPath) => {
          if (!newNote) return;
          setNewNote(null);
          startLocalNote(categoryPath, newNote.shareId);
        }}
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
    queryFn: ({ signal }) =>
      api.getDirs(
        {
          scope,
          share_id: shareId || undefined,
          path: '',
          depth: 1,
          sort: 'name',
          sort_dir: 'asc',
        },
        { signal },
      ),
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
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {t('取消')}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={busy}
            onClick={() => onSubmit(targetDir)}
          >
            {busy ? t('创建中…') : t('创建并打开')}
          </Button>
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
                <span className="new-note-dir-check">
                  {targetDir === item.path ? <Check size={14} aria-hidden /> : null}
                </span>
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
              <span className="new-note-dir-check">
                {targetDir === '' ? <Check size={14} aria-hidden /> : null}
              </span>
              <span className="new-note-dir-text">{t('未分类（根层）')}</span>
            </button>
          </div>
        )}
        <p className="caption">{t('新笔记先保存在本地；输入标题或手动保存后才创建后端笔记。')}</p>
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
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {t('取消')}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={disabled}
            onClick={() => onSubmit(name.trim())}
          >
            {busy ? t('创建中…') : t('创建笔记本')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <label className="label" htmlFor="new-dir-name">{t('笔记本名')}</label>
          <Input
            id="new-dir-name"
            className="w-full"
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
