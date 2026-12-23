import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { ShareDrawer } from '../ShareDrawer';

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
  Drawer: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <section>{children}</section> : null,
  ConfirmDialog: () => null,
}));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderDrawer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ShareDrawer
        open
        target={{ type: 'note', noteId: 'n1', title: '笔记' }}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

describe('ShareDrawer candidate search', () => {
  it('debounces keystrokes and only requests the final keyword after typing pauses', async () => {
    vi.spyOn(api, 'getShares').mockResolvedValue({
      items: [],
      page: 1,
      page_size: 100,
      has_more: false,
    });
    const getCandidates = vi.spyOn(api, 'getShareCandidates').mockResolvedValue({
      items: [],
      page: 1,
      page_size: 50,
      has_more: false,
    });

    renderDrawer();
    const input = screen.getByLabelText('添加成员');

    fireEvent.change(input, { target: { value: 'l' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    fireEvent.change(input, { target: { value: 'li' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    fireEvent.change(input, { target: { value: 'lin' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(249);
    });
    expect(getCandidates).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(getCandidates).toHaveBeenCalledTimes(1);
    expect(getCandidates).toHaveBeenCalledWith(
      'lin',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
