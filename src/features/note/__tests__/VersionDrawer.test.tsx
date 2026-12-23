import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { VersionDrawer } from '../VersionDrawer';

const { toastSpy } = vi.hoisted(() => ({ toastSpy: vi.fn() }));

vi.mock('../../../app/useI18n', () => ({
  useI18n: () => ({ t: (text: string) => text, lang: 'zh-CN' }),
}));
vi.mock('../../../app/PreferencesContext', () => ({
  usePreferences: () => ({ uiLang: 'zh-CN' }),
}));
vi.mock('../../../app/ToastContext', () => ({
  useToast: () => ({ toast: toastSpy }),
  errorText: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
vi.mock('../../../components/Overlays', () => ({
  Drawer: ({
    open,
    children,
    footer,
  }: {
    open: boolean;
    children: React.ReactNode;
    footer?: React.ReactNode;
  }) =>
    open ? (
      <section>
        <div>{children}</div>
        <footer>{footer}</footer>
      </section>
    ) : null,
  ConfirmDialog: ({
    open,
    confirmText,
    busy,
    onConfirm,
  }: {
    open: boolean;
    confirmText: string;
    busy?: boolean;
    onConfirm: () => void;
  }) =>
    open ? (
      <button type="button" disabled={busy} onClick={onConfirm}>
        {confirmText}
      </button>
    ) : null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderDrawer(
  onRestored: (content: string, etag: string) => void,
  beforeRollback?: () => Promise<boolean>,
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <VersionDrawer
        open
        noteId="n1"
        canEdit
        isOwner
        currentContent="current content"
        beforeRollback={beforeRollback}
        onRestored={onRestored}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

describe('VersionDrawer rollback', () => {
  it('disables rollback until version content is loaded and restores that version content', async () => {
    vi.spyOn(api, 'getVersions').mockResolvedValue({
      items: [{ ts: 100, size: 12, created_at: 100, version: 1 }],
    });
    let resolveDetail: ((value: { ts: number; content: string; size: number }) => void) | null = null;
    vi.spyOn(api, 'getVersion').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDetail = resolve;
        }),
    );
    const rollbackSpy = vi.spyOn(api, 'rollbackVersion').mockResolvedValue({ version: 2, etag: '"v2"' });
    vi.spyOn(api, 'deleteVersion').mockResolvedValue(undefined);
    const onRestored = vi.fn();

    renderDrawer(onRestored);

    const compare = await screen.findByRole('button', { name: '并排对比' });
    fireEvent.click(compare);

    const rollbackButton = await screen.findByRole('button', { name: '回滚到此版本' });
    expect((rollbackButton as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      resolveDetail?.({ ts: 100, content: 'historical content', size: 12 });
    });

    await waitFor(() => {
      expect((rollbackButton as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(rollbackButton);
    fireEvent.click(screen.getByRole('button', { name: '回滚' }));

    await waitFor(() => {
      expect(rollbackSpy).toHaveBeenCalledWith('n1', 100);
    });
    expect(onRestored).toHaveBeenCalledWith('historical content', '"v2"');
    expect(onRestored).not.toHaveBeenCalledWith('current content', expect.anything());
  });
});

describe('VersionDrawer rollback pre-save', () => {
  it('saves dirty editor content before calling rollback', async () => {
    vi.spyOn(api, 'getVersions').mockResolvedValue({
      items: [{ ts: 100, size: 12, created_at: 100, version: 1 }],
    });
    vi.spyOn(api, 'getVersion').mockResolvedValue({ ts: 100, content: 'historical content', size: 12 });
    const events: string[] = [];
    vi.spyOn(api, 'rollbackVersion').mockImplementation(async () => {
      events.push('rollback');
      return { version: 2, etag: '"v2"' };
    });
    vi.spyOn(api, 'deleteVersion').mockResolvedValue(undefined);
    const onRestored = vi.fn();

    renderDrawer(onRestored, async () => {
      events.push('save');
      return true;
    });

    fireEvent.click(await screen.findByRole('button', { name: '并排对比' }));
    const rollbackButton = await screen.findByRole('button', { name: '回滚到此版本' });
    await waitFor(() => expect((rollbackButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(rollbackButton);
    fireEvent.click(screen.getByRole('button', { name: '回滚' }));

    await waitFor(() => expect(onRestored).toHaveBeenCalledWith('historical content', '"v2"'));
    expect(events).toEqual(['save', 'rollback']);
  });

  it('aborts rollback without calling the API when pre-save fails', async () => {
    vi.spyOn(api, 'getVersions').mockResolvedValue({
      items: [{ ts: 100, size: 12, created_at: 100, version: 1 }],
    });
    vi.spyOn(api, 'getVersion').mockResolvedValue({ ts: 100, content: 'historical content', size: 12 });
    const rollbackSpy = vi.spyOn(api, 'rollbackVersion').mockResolvedValue({ version: 2, etag: '"v2"' });
    vi.spyOn(api, 'deleteVersion').mockResolvedValue(undefined);
    const onRestored = vi.fn();

    renderDrawer(onRestored, async () => false);

    fireEvent.click(await screen.findByRole('button', { name: '并排对比' }));
    const rollbackButton = await screen.findByRole('button', { name: '回滚到此版本' });
    await waitFor(() => expect((rollbackButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(rollbackButton);
    fireEvent.click(screen.getByRole('button', { name: '回滚' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: '回滚' })).toBeNull());
    expect(rollbackSpy).not.toHaveBeenCalled();
    expect(onRestored).not.toHaveBeenCalled();
  });
});
