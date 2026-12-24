import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../../lib/api';
import type { DirItem } from '../../lib/types';
import { NotebookManagePage } from '../NotebookManagePage';

const { trackSpy, toastSpy } = vi.hoisted(() => ({ trackSpy: vi.fn(), toastSpy: vi.fn() }));

vi.mock('../../app/useI18n', () => ({
  useI18n: () => ({
    t: (text: string, vars?: Record<string, string | number>) =>
      vars ? text.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key])) : text,
    lang: 'zh-CN',
  }),
}));
vi.mock('../../app/PreferencesContext', () => ({
  usePreferences: () => ({ uiLang: 'zh-CN' }),
}));
vi.mock('../../app/AuthContext', () => ({
  useAuth: () => ({ session: { user: { user_uuid: 'u1' } } }),
}));
vi.mock('../../app/ToastContext', () => ({
  useToast: () => ({ toast: toastSpy }),
  errorText: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
vi.mock('../../app/TaskCenter', () => ({
  NOTEBOOK_SCOPE_JOB_TYPES: ['move_dir', 'delete_dir'],
  TRASH_JOB_TYPES: ['restore_dir', 'purge_note', 'purge_notes', 'purge_dir'],
  useTaskBusy: () => undefined,
  useTaskCenter: () => ({ jobs: [], track: trackSpy }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  trackSpy.mockReset();
  toastSpy.mockReset();
});

function dirItem(): DirItem {
  return {
    path: '工作',
    relative_path: '工作',
    share_root_name: null,
    share_id: null,
    owner_name: null,
    level: 'owner',
    name: '工作',
    type: 'dir',
    note_id: null,
    updated_at: 1,
    has_children: false,
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={['/notebooks/manage?path=%E5%B7%A5%E4%BD%9C']}>
      <QueryClientProvider client={client}>
        <NotebookManagePage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('NotebookManagePage delete entry', () => {
  it('requires typing the notebook name before submitting the delete task', async () => {
    vi.spyOn(api, 'getDirs').mockResolvedValue({ items: [dirItem()] });
    const deleteDir = vi.spyOn(api, 'deleteDir').mockResolvedValue({ job_id: 'job-1' });

    renderPage();

    // 删除入口在管理页左侧「危险操作」分组，不在侧栏菜单。
    fireEvent.click(await screen.findByRole('button', { name: '删除笔记本' }));
    const actionButtons = screen.getAllByRole('button', { name: '删除笔记本' });
    fireEvent.click(actionButtons[actionButtons.length - 1]);

    const input = await screen.findByLabelText('输入「工作」确认');
    const confirm = screen.getByRole('button', { name: '永久删除' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    fireEvent.change(input, { target: { value: '工' } });
    expect(confirm.disabled).toBe(true);

    fireEvent.change(input, { target: { value: '工作' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(deleteDir).toHaveBeenCalledWith({ path: '工作' });
    });
    expect(trackSpy).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({
        type: 'delete_dir',
        target: '工作',
        paths: ['工作'],
      }),
    );
    expect(toastSpy).toHaveBeenCalledWith('已提交删除任务，进度见任务中心');
  });
});
