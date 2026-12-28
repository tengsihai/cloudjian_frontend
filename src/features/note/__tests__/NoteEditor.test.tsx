import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useRef, type ReactNode } from 'react';
import type { NoteDetail } from '../../../lib/types';
import { ApiError } from '../../../lib/errors';
import { createLocalNote, draftStorageKey, readLocalNote, writeLocalNote } from '../../../lib/localNotes';
import { NoteEditor } from '../NoteEditor';

const h = vi.hoisted(() => ({
  toast: vi.fn(),
  track: vi.fn(),
  navigate: vi.fn(),
  location: { pathname: '/notes/n-1', search: '', hash: '', state: null as unknown, key: 'default' },
  uploadImage: vi.fn(),
  api: {
    getNote: vi.fn(),
    saveNote: vi.fn(),
    createNote: vi.fn(),
    getGraph: vi.fn(),
  },
}));

vi.mock('../../../lib/api', () => ({ api: h.api }));

interface MockEditorView {
  dom: HTMLTextAreaElement;
  readonly state: {
    doc: { toString: () => string };
    selection: { main: { from: number; to: number } };
  };
  dispatch(tr: {
    changes?: { from: number; to: number; insert: string };
    selection?: { anchor: number };
  }): void;
  focus: () => void;
}

vi.mock('@uiw/react-codemirror', () => ({
  default: function MockCodeMirror({
    value,
    onChange,
    onCreateEditor,
  }: {
    value: string;
    onChange?: (value: string) => void;
    onCreateEditor?: (view: MockEditorView) => void;
  }) {
    const ref = useRef<HTMLTextAreaElement>(null);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    useEffect(() => {
      const el = ref.current;
      if (!el || !onCreateEditor) return;
      onCreateEditor({
        dom: el,
        get state() {
          const doc = el.value;
          return {
            doc: { toString: () => doc },
            selection: {
              main: {
                from: el.selectionStart ?? doc.length,
                to: el.selectionEnd ?? doc.length,
              },
            },
          };
        },
        dispatch(tr) {
          const current = el.value;
          const change = tr.changes;
          const next = change
            ? `${current.slice(0, change.from)}${change.insert}${current.slice(change.to)}`
            : current;
          if (next !== current) onChangeRef.current?.(next);
          if (tr.selection) el.setSelectionRange(tr.selection.anchor, tr.selection.anchor);
        },
        focus() {
          el.focus();
        },
      });
    }, [onCreateEditor]);
    return (
      <textarea
        ref={ref}
        aria-label="正文编辑器"
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
      />
    );
  },
}));

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    useNavigate: () => h.navigate,
    useLocation: () => h.location,
  };
});

vi.mock('../../../app/AuthContext', () => ({
  useAuth: () => ({
    session: {
      accessToken: 'token',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 60_000,
      user: { user_uuid: 'u1', username: 'tester', role: 'user' },
    },
  }),
}));

vi.mock('../../../app/PreferencesContext', () => ({
  usePreferences: () => ({
    profile: { editor_mode: 'wysiwyg' },
    uiLang: 'zh-CN',
    resolvedTheme: 'light',
  }),
}));

vi.mock('../../../app/useI18n', () => ({
  useI18n: () => ({
    t: (text: string, vars?: Record<string, unknown>) =>
      text.replace(/\{(\w+)\}/g, (match, key: string) =>
        vars && key in vars ? String(vars[key]) : match,
      ),
    lang: 'zh-CN',
  }),
}));

vi.mock('../../../app/ToastContext', () => ({
  useToast: () => ({ toast: h.toast }),
  errorText: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));

vi.mock('../../../app/TaskCenter', () => ({
  NOTEBOOK_SCOPE_JOB_TYPES: [],
  useTaskBusy: () => null,
  useTaskCenter: () => ({ track: h.track }),
}));

vi.mock('../../../lib/livePreview', () => ({
  livePreview: () => [],
}));

vi.mock('../../../lib/mindmapView', () => ({
  destroyMindMaps: vi.fn(),
  mountMindMaps: vi.fn(),
}));

vi.mock('../../../lib/mermaid', () => ({
  hydrateMermaid: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../lib/fileMedia', () => ({
  hydrateFileMedia: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../lib/codeCopy', () => ({
  hydrateCodeCopyButtons: vi.fn(),
}));

vi.mock('../../../lib/assets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/assets')>();
  return {
    ...actual,
    uploadImage: (...args: Parameters<typeof actual.uploadImage>) => h.uploadImage(...args),
    hydrateAssetImages: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('../../../ui', () => ({
  Button: ({
    children,
    variant: _variant,
    size: _size,
    ...props
  }: {
    children?: ReactNode;
    variant?: string;
    size?: string;
  } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  IconButton: ({
    label,
    children,
    onClick,
    disabled,
  }: {
    label?: string;
    children?: ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  Tooltip: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Dropdown: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

vi.mock('../../../components/Overlays', () => ({
  Modal: ({ open, children }: { open: boolean; children?: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
  ConfirmDialog: ({
    open,
    confirmText,
    onConfirm,
    onClose,
  }: {
    open: boolean;
    confirmText: string;
    onConfirm: () => void;
    onClose: () => void;
  }) =>
    open ? (
      <div role="dialog">
        <button type="button" onClick={onConfirm}>
          {confirmText}
        </button>
        <button type="button" onClick={onClose}>
          取消
        </button>
      </div>
    ) : null,
}));

vi.mock('../EditorToolbar', () => ({ EditorToolbar: () => null }));
vi.mock('../FileDrawer', () => ({ FileDrawer: () => null }));
vi.mock('../NoteBacklinksFooter', () => ({ NoteBacklinksFooter: () => null }));
vi.mock('../NoteOutline', () => ({ NoteOutline: () => null }));
vi.mock('../EmbedDialog', () => ({ EmbedDialog: () => null }));
vi.mock('../BacklinksDrawer', () => ({ BacklinksDrawer: () => null }));
vi.mock('../GraphOverlay', () => ({ GraphOverlay: () => null }));
vi.mock('../FindPopover', () => ({ FindPopover: () => null }));
vi.mock('../PublicShareDialog', () => ({ PublicShareDialog: () => null }));
vi.mock('../ShareDrawer', () => ({ ShareDrawer: () => null }));
vi.mock('../VersionDrawer', () => ({ VersionDrawer: () => null }));
vi.mock('../ImageDrawer', () => ({ ImageDrawer: () => null }));
vi.mock('../MindMapModal', () => ({ MindMapModal: () => null }));
vi.mock('../TransferNoteModal', () => ({ TransferNoteModal: () => null }));
vi.mock('../DocStats', () => ({ DocStats: () => null }));
vi.mock('../../../components/TaskBusyOverlay', () => ({ TaskBusyOverlay: () => null }));

function makeNote(overrides: Partial<NoteDetail & { etag: string }> = {}) {
  return {
    note_id: 'n-1',
    slug: 'note',
    category_path: '工作',
    relative_path: '工作',
    share_root_name: null,
    share_id: null,
    level: 'owner' as const,
    title: '原标题',
    tags: [] as string[],
    created_at: 1,
    updated_at: 2,
    version: 1,
    owner_name: 'tester',
    lang: 'zh-CN',
    content: '原正文',
    etag: '"v1"',
    ...overrides,
  };
}

function renderEditor(noteId = 'n-1') {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 5 * 60_000 },
      mutations: { retry: false },
    },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <NoteEditor noteId={noteId} />
    </QueryClientProvider>,
  );
  return { client, ...view };
}

async function openEditor() {
  const edit = await screen.findByRole('button', { name: '编辑' });
  fireEvent.click(edit);
  return (await screen.findByLabelText('正文编辑器')) as HTMLTextAreaElement;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  h.toast.mockReset();
  h.uploadImage.mockReset();
  h.api.getNote.mockReset();
  h.api.saveNote.mockReset();
  h.api.createNote.mockReset();
  h.api.getGraph.mockReset();
  h.location.pathname = '/notes/n-1';
  h.location.search = '';
  h.api.getGraph.mockResolvedValue({ notes: [], links: [] });
  h.api.getNote.mockResolvedValue(makeNote());
  h.api.saveNote.mockResolvedValue({ etag: '"v2"', version: 2, updated_at: 3 });
});

afterEach(() => {
  cleanup();
});

describe('NoteEditor save lifecycle', () => {
  it('manual save sends the current title/content/etag and updates the cache', async () => {
    const { client } = renderEditor();
    const editor = await openEditor();

    fireEvent.change(editor, { target: { value: '新正文' } });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() =>
      expect(h.api.saveNote).toHaveBeenCalledWith('n-1', {
        title: '原标题',
        content: '新正文',
        tags: [],
        etag: '"v1"',
      }),
    );
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('保存成功'));
    await waitFor(() => expect(screen.getByText('已保存')).toBeTruthy());
    expect(client.getQueryData<{ etag: string; content: string }>(['note', 'n-1'])).toMatchObject({
      etag: '"v2"',
      content: '新正文',
    });
  });

  it('keeps a local draft and shows the error when a save fails, then retries manually', async () => {
    h.api.getNote.mockResolvedValue(makeNote({ etag: '"v1"' }));
    h.api.saveNote
      .mockRejectedValueOnce(new ApiError(500, '服务暂时不可用'))
      .mockResolvedValueOnce({ etag: '"v2"', version: 2, updated_at: 3 });
    renderEditor();
    const editor = await openEditor();

    fireEvent.change(editor, { target: { value: '失败也要保留' } });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('保存失败：服务暂时不可用', 'error'));
    await waitFor(() => expect(screen.getByText('保存失败')).toBeTruthy());
    const rawDraft = localStorage.getItem(draftStorageKey('u1', 'n-1'));
    expect(rawDraft).toBeTruthy();
    expect(JSON.parse(rawDraft ?? '{}')).toMatchObject({
      content: '失败也要保留',
      etag: '"v1"',
    });

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(h.api.saveNote).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText('已保存')).toBeTruthy());
  });

  it('pauses autosave after a 409 conflict and still allows manual retry', async () => {
    h.api.saveNote
      .mockRejectedValueOnce(new ApiError(409, 'JOB_RUNNING'))
      .mockResolvedValueOnce({ etag: '"v2"', version: 2, updated_at: 3 });
    renderEditor();
    const editor = await openEditor();

    fireEvent.change(editor, { target: { value: '自动保存' } });
    fireEvent.blur(window);

    await waitFor(() => expect(h.api.saveNote).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText('自动保存已暂停')).toBeTruthy());

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(h.api.saveNote).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText('已保存')).toBeTruthy());
  });

  it('tells the user when manual save is pressed while a save is already in flight', async () => {
    let resolveSave!: (value: { etag: string; version: number; updated_at: number }) => void;
    h.api.saveNote.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    renderEditor();
    const editor = await openEditor();

    fireEvent.change(editor, { target: { value: '保存中内容' } });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(h.api.saveNote).toHaveBeenCalledTimes(1));

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('正在保存，请稍候'));

    resolveSave({ etag: '"v2"', version: 2, updated_at: 3 });
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('保存成功'));
  });

  it('exposes an accessible title input limited to 120 characters', async () => {
    renderEditor();
    await screen.findByRole('button', { name: '编辑' });

    const titleInput = screen.getByLabelText('标题') as HTMLInputElement;
    expect(titleInput.maxLength).toBe(120);
  });

  it('writes the pending draft synchronously on unmount', async () => {
    const { unmount } = renderEditor();
    const editor = await openEditor();

    fireEvent.change(editor, { target: { value: '卸载前的最后一段' } });
    unmount();

    const raw = localStorage.getItem(draftStorageKey('u1', 'n-1'));
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw ?? '{}')).toMatchObject({ content: '卸载前的最后一段' });
  });
});

describe('NoteEditor draft and conflict handling', () => {
  it('restores a local draft with its original etag and discards it after saving', async () => {
    h.api.getNote.mockResolvedValue(makeNote({ etag: '"v1"', content: '服务端正文' }));
    h.api.saveNote.mockResolvedValue({ etag: '"v2"', version: 2, updated_at: 3 });
    const key = draftStorageKey('u1', 'n-1');
    localStorage.setItem(
      key,
      JSON.stringify({
        etag: '"v0"',
        title: '草稿标题',
        content: '草稿正文',
        tags: ['草稿'],
        at: Date.now(),
      }),
    );
    renderEditor();

    await screen.findByText(/检测到 .* 的本地草稿/);
    fireEvent.click(screen.getByRole('button', { name: '恢复' }));
    const editor = (await openEditor()) as HTMLTextAreaElement;
    expect(editor.value).toBe('草稿正文');
    expect((screen.getByPlaceholderText('无标题文档') as HTMLInputElement).value).toBe('草稿标题');

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() =>
      expect(h.api.saveNote).toHaveBeenCalledWith('n-1', {
        title: '草稿标题',
        content: '草稿正文',
        tags: ['草稿'],
        etag: '"v0"',
      }),
    );
    await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
  });

  it('opens the conflict panel on 412, applies the merged result with the server etag', async () => {
    h.api.getNote
      .mockResolvedValueOnce(makeNote({ etag: '"v1"', version: 1, content: '原正文' }))
      .mockResolvedValueOnce(
        makeNote({
          etag: '"v2"',
          version: 2,
          title: '服务端标题',
          content: '服务端新正文',
        }),
      );
    h.api.saveNote
      .mockRejectedValueOnce(new ApiError(412, 'NOTE_CONFLICT'))
      .mockResolvedValueOnce({ etag: '"v3"', version: 3, updated_at: 4 });
    renderEditor();
    const editor = await openEditor();

    fireEvent.change(editor, { target: { value: '我的新正文' } });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await screen.findByText('这篇笔记已在其他窗口更新，请选择保留方式');
    expect(h.api.getNote).toHaveBeenCalledTimes(2);
    expect(screen.getByText('服务端 v2')).toBeTruthy();
    expect(screen.getAllByText('服务端新正文').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '全部保留我的' }));
    fireEvent.click(screen.getByRole('button', { name: '应用合并结果' }));

    await waitFor(() => expect(h.api.saveNote).toHaveBeenCalledTimes(2));
    expect(h.api.saveNote.mock.calls[1][1]).toMatchObject({
      content: '我的新正文',
      etag: '"v2"',
    });
    await waitFor(() =>
      expect(screen.queryByText('这篇笔记已在其他窗口更新，请选择保留方式')).toBeNull(),
    );
  });
});

describe('NoteEditor local conversion and uploads', () => {
  it('converts a local new note into a server note and removes the local draft', async () => {
    const local = createLocalNote('u1', '工作', null);
    writeLocalNote('u1', { ...local, title: '本地标题', content: '本地正文' });
    h.location.pathname = `/notes/${local.note_id}`;
    const createdDetail = makeNote({
      note_id: 'n-new',
      title: '本地标题',
      content: '本地更新',
      etag: '"new-1"',
      version: 1,
    });
    h.api.createNote.mockResolvedValue({ note_id: 'n-new', detail: createdDetail });
    const { client } = renderEditor(local.note_id);

    const editor = (await screen.findByLabelText('正文编辑器')) as HTMLTextAreaElement;
    expect(editor.value).toBe('本地正文');
    fireEvent.change(editor, { target: { value: '本地更新' } });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() =>
      expect(h.api.createNote).toHaveBeenCalledWith({
        title: '本地标题',
        category_path: '工作',
        share_id: null,
        content: '本地更新',
        tags: [],
      }),
    );
    await waitFor(() =>
      expect(h.navigate).toHaveBeenCalledWith('/notes/n-new', {
        replace: true,
        state: { editNew: true, savedLocalId: local.note_id },
      }),
    );
    expect(readLocalNote('u1', local.note_id)).toBeNull();
    expect(client.getQueryData<{ note_id: string }>(['note', 'n-new'])).toMatchObject({
      note_id: 'n-new',
      content: '本地更新',
    });
  });

  it('does not navigate back if the editor unmounts while creating a local note', async () => {
    const local = createLocalNote('u1', '工作', null);
    writeLocalNote('u1', { ...local, title: '本地标题', content: '本地正文' });
    h.location.pathname = `/notes/${local.note_id}`;
    let resolveCreate!: (value: { note_id: string; detail: ReturnType<typeof makeNote> }) => void;
    h.api.createNote.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const createdDetail = makeNote({
      note_id: 'n-new',
      title: '本地标题',
      content: '本地正文',
      etag: '"new-1"',
      version: 1,
    });
    const { client, unmount } = renderEditor(local.note_id);
    await screen.findByLabelText('正文编辑器');
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(h.api.createNote).toHaveBeenCalledTimes(1));

    unmount();
    resolveCreate({ note_id: 'n-new', detail: createdDetail });

    await waitFor(() =>
      expect(client.getQueryData(['note', 'n-new'])).toMatchObject({
        note_id: 'n-new',
        content: '本地正文',
      }),
    );
    expect(h.navigate).not.toHaveBeenCalled();
    expect(readLocalNote('u1', local.note_id)).toBeNull();
  });

  it('keeps an untitled local note local when manually saved', async () => {
    const local = createLocalNote('u1', '工作', null);
    writeLocalNote('u1', { ...local, title: '', content: '还没起标题' });
    h.location.pathname = `/notes/${local.note_id}`;
    renderEditor(local.note_id);

    await screen.findByLabelText('正文编辑器');
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    await waitFor(() => expect(screen.getByText('已保存到本地')).toBeTruthy());
    expect(h.api.createNote).not.toHaveBeenCalled();
    expect(readLocalNote('u1', local.note_id)?.content).toBe('还没起标题');
  });

  it('uploads dropped images, inserts markdown, and saves the updated content', async () => {
    h.uploadImage.mockResolvedValue({
      filename: 'photo.png',
      markdown: '![photo.png](https://cdn.example/photo.png)',
      asset_id: 'a1',
      preview_url: null,
      uploaded: true,
    });
    renderEditor();
    const editor = await openEditor();
    editor.setSelectionRange(editor.value.length, editor.value.length);
    const body = document.querySelector('.editor-body');
    expect(body).toBeTruthy();
    const file = new File(['image'], 'photo.png', { type: 'image/png' });

    fireEvent.drop(body as Element, {
      dataTransfer: { files: [file], types: ['Files'] },
    });

    await waitFor(() => expect(h.uploadImage).toHaveBeenCalledWith(file, { note_id: 'n-1' }));
    await waitFor(() =>
      expect((screen.getByLabelText('正文编辑器') as HTMLTextAreaElement).value).toBe(
        '原正文\n\n![photo.png](https://cdn.example/photo.png)',
      ),
    );
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('已插入 1 张图片'));

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() =>
      expect(h.api.saveNote).toHaveBeenCalledWith(
        'n-1',
        expect.objectContaining({
          content: '原正文\n\n![photo.png](https://cdn.example/photo.png)',
        }),
      ),
    );
  });

  it('keeps text typed while an image upload is in flight', async () => {
    let resolveUpload!: (result: {
      filename: string;
      markdown: string;
      asset_id: string;
      preview_url: null;
      uploaded: boolean;
    }) => void;
    h.uploadImage.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUpload = resolve;
        }),
    );
    renderEditor();
    const editor = await openEditor();
    const body = document.querySelector('.editor-body');
    const file = new File(['image'], 'photo.png', { type: 'image/png' });

    fireEvent.drop(body as Element, {
      dataTransfer: { files: [file], types: ['Files'] },
    });
    await waitFor(() => expect(h.uploadImage).toHaveBeenCalledWith(file, { note_id: 'n-1' }));

    // 上传耗时期间继续输入并移动光标：插入位置必须同时基于最新正文和当前选区。
    fireEvent.change(editor, { target: { value: '新开头\n\n原正文' } });
    editor.setSelectionRange(3, 3);
    resolveUpload({
      filename: 'photo.png',
      markdown: '![photo.png](https://cdn.example/photo.png)',
      asset_id: 'a1',
      preview_url: null,
      uploaded: true,
    });

    await waitFor(() =>
      expect(editor.value).toBe(
        '新开头\n\n![photo.png](https://cdn.example/photo.png)\n\n原正文',
      ),
    );
  });

  it('inserts uploaded images in preview mode using the latest content', async () => {
    h.uploadImage.mockResolvedValue({
      filename: 'photo.png',
      markdown: '![photo.png](https://cdn.example/photo.png)',
      asset_id: 'a1',
      preview_url: null,
      uploaded: true,
    });
    renderEditor();
    await screen.findByRole('button', { name: '编辑' });
    const body = document.querySelector('.editor-body');
    const file = new File(['image'], 'photo.png', { type: 'image/png' });

    fireEvent.drop(body as Element, {
      dataTransfer: { files: [file], types: ['Files'] },
    });

    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('已插入 1 张图片'));
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    const editor = (await screen.findByLabelText('正文编辑器')) as HTMLTextAreaElement;
    expect(editor.value).toBe(
      '原正文\n\n![photo.png](https://cdn.example/photo.png)',
    );
  });

  it('blocks non-SVG image uploads on an unsaved local note', async () => {
    const local = createLocalNote('u1', '工作', null);
    writeLocalNote('u1', { ...local, title: '本地标题', content: '正文' });
    h.location.pathname = `/notes/${local.note_id}`;
    renderEditor(local.note_id);
    await screen.findByLabelText('正文编辑器');
    const body = document.querySelector('.editor-body');
    fireEvent.drop(body as Element, {
      dataTransfer: {
        files: [new File(['image'], 'photo.png', { type: 'image/png' })],
        types: ['Files'],
      },
    });

    await waitFor(() =>
      expect(h.toast).toHaveBeenCalledWith('请先输入标题保存笔记，再插入图片', 'error'),
    );
    expect(h.uploadImage).not.toHaveBeenCalled();
  });
});

describe('NoteEditor preview image actions', () => {
  async function findPreviewImage() {
    return waitFor(() => {
      const image = document.querySelector<HTMLImageElement>('.md-preview img');
      if (!image) throw new Error('preview image not rendered');
      return image;
    });
  }

  it('only offers fullscreen preview when clicking an image in preview mode', async () => {
    h.api.getNote.mockResolvedValue(
      makeNote({ content: '![示例图片](https://cdn.example/photo.png)' }),
    );
    renderEditor();
    const image = await findPreviewImage();

    fireEvent.click(image);

    expect(await screen.findByRole('button', { name: '全屏预览' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '删除图片' })).toBeNull();
    expect(screen.queryByRole('button', { name: '拖拽调整大小' })).toBeNull();
  });

  it('keeps delete and resize actions for owner in split preview', async () => {
    h.api.getNote.mockResolvedValue(
      makeNote({ content: '![示例图片](https://cdn.example/photo.png)' }),
    );
    renderEditor();
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '分屏' }));
    const image = await findPreviewImage();

    fireEvent.click(image);

    expect(await screen.findByRole('button', { name: '全屏预览' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '删除图片' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '拖拽调整大小' })).toBeTruthy();
  });
});

describe('NoteEditor preview task checkboxes', () => {
  async function findTaskCheckboxes() {
    return waitFor(() => {
      const inputs = Array.from(
        document.querySelectorAll<HTMLInputElement>('.md-preview input.md-task-checkbox'),
      );
      if (inputs.length === 0) throw new Error('preview task checkboxes not rendered');
      return inputs;
    });
  }

  it('toggles a task item from preview mode and saves the updated content', async () => {
    h.api.getNote.mockResolvedValue(makeNote({ content: '- [ ] 待办\n- [x] 已完成' }));
    renderEditor();
    const [first] = await findTaskCheckboxes();
    expect(first.disabled).toBe(false);

    fireEvent.click(first);

    await waitFor(() => {
      const inputs = Array.from(
        document.querySelectorAll<HTMLInputElement>('.md-preview input.md-task-checkbox'),
      );
      expect(inputs[0]?.checked).toBe(true);
    });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() =>
      expect(h.api.saveNote).toHaveBeenCalledWith('n-1', {
        title: '原标题',
        content: '- [x] 待办\n- [x] 已完成',
        tags: [],
        etag: '"v1"',
      }),
    );
  });

  it('toggles task items in split preview and syncs the source editor', async () => {
    h.api.getNote.mockResolvedValue(makeNote({ content: '- [ ] 父项\n  - [x] 子项' }));
    renderEditor();
    const editor = await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '分屏' }));
    const inputs = await findTaskCheckboxes();

    fireEvent.click(inputs[1]);

    await waitFor(() => expect(editor.value).toBe('- [ ] 父项\n  - [ ] 子项'));
  });

  it('keeps task checkboxes disabled for read-only shares', async () => {
    h.api.getNote.mockResolvedValue(makeNote({ level: 'read', content: '- [ ] 待办' }));
    renderEditor();
    const [checkbox] = await findTaskCheckboxes();
    expect(checkbox.disabled).toBe(true);
  });
});
