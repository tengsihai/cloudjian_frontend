import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../../lib/api';
import { SearchPalette, isSearchQueryReady, normalizeSearchQuery } from '../SearchPalette';

vi.mock('../../app/useI18n', () => ({
  useI18n: () => ({
    t: (text: string, vars?: Record<string, string | number>) =>
      vars ? text.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key])) : text,
    lang: 'zh-CN',
  }),
}));
vi.mock('../../app/AuthContext', () => ({
  useAuth: () => ({ session: { user: { user_uuid: 'u1' } } }),
}));

afterEach(() => {
  cleanup();
});

function renderPalette() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <SearchPalette open onClose={vi.fn()} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('SearchPalette minimum query length', () => {
  it('normalizes and requires at least two characters', () => {
    expect(normalizeSearchQuery('　一 ')).toBe('一');
    expect(isSearchQueryReady('一')).toBe(false);
    expect(isSearchQueryReady('　a')).toBe(false);
    expect(isSearchQueryReady('😀')).toBe(false);
    expect(isSearchQueryReady('一个')).toBe(true);
    expect(isSearchQueryReady('ab')).toBe(true);
  });

  it('does not request search for a single-character query and shows a hint', async () => {
    const searchSpy = vi.spyOn(api, 'search').mockResolvedValue({ items: [], has_more: false, total_hint: 0 });
    renderPalette();
    const input = screen.getByPlaceholderText('搜索标题和正文…');
    fireEvent.change(input, { target: { value: '一' } });
    expect(await screen.findByText('至少输入 2 个字符')).toBeTruthy();
    // 防抖 180ms 之后仍不应发起请求。
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(searchSpy).not.toHaveBeenCalled();
    expect(screen.queryByText('搜索失败，请稍后重试')).toBeNull();
  });

  it('requests search once the query has at least two characters', async () => {
    const searchSpy = vi.spyOn(api, 'search').mockResolvedValue({ items: [], has_more: false, total_hint: 0 });
    renderPalette();
    const input = screen.getByPlaceholderText('搜索标题和正文…');
    fireEvent.change(input, { target: { value: '一个' } });
    await waitFor(() => expect(searchSpy).toHaveBeenCalledTimes(1), { timeout: 1500 });
    expect(searchSpy.mock.calls[0][0]).toBe('一个');
    expect(await screen.findByText('没有找到「一个」相关的内容')).toBeTruthy();
  });
});
