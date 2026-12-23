import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../../../lib/api';
import { GraphOverlay } from '../GraphOverlay';

vi.mock('../../../app/useI18n', () => ({
  useI18n: () => ({ t: (text: string) => text, lang: 'zh-CN' }),
}));
vi.mock('../../../app/PreferencesContext', () => ({
  usePreferences: () => ({ uiLang: 'zh-CN' }),
}));
vi.mock('../../../app/ToastContext', () => ({
  useToast: () => ({ toast: vi.fn() }),
  errorText: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderOverlay() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <GraphOverlay noteId="n1" categoryPath="工作" onClose={vi.fn()} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('GraphOverlay query states', () => {
  it('shows an error state with retry instead of the empty state when the graph query fails', async () => {
    const getGraph = vi
      .spyOn(api, 'getGraph')
      .mockRejectedValueOnce(new Error('网络异常'))
      .mockResolvedValueOnce({ notes: [] });

    renderOverlay();

    await waitFor(() => expect(screen.getByText('加载失败')).toBeTruthy());
    expect(screen.getByText('网络异常')).toBeTruthy();
    expect(screen.queryByText('还没有笔记')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '重试' }));

    await waitFor(() => expect(screen.getByText('还没有笔记')).toBeTruthy());
    expect(getGraph).toHaveBeenCalledTimes(2);
  });
});
