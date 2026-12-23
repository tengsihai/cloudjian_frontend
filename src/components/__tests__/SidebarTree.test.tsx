import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../../lib/api';
import type { DirItem, ShareItem } from '../../lib/types';
import { SharedTree } from '../SidebarTree';

const { t } = vi.hoisted(() => ({
  t: (text: string, vars?: Record<string, string | number>) =>
    vars ? text.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key])) : text,
}));

vi.mock('../../app/useI18n', () => ({
  useI18n: () => ({ t, lang: 'zh-CN' }),
}));
vi.mock('../../ui', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Dropdown: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function dirItem(path: string, name: string, shareId = 's1'): DirItem {
  return {
    path,
    relative_path: path,
    share_root_name: null,
    share_id: shareId,
    owner_name: 'zhang.wei',
    level: 'read',
    name,
    type: 'dir',
    note_id: null,
    updated_at: 1,
    has_children: true,
  };
}

function share(): ShareItem {
  return {
    share_id: 's1',
    owner_uuid: 'u-owner',
    owner_name: 'zhang.wei',
    grantee_uuid: 'u-me',
    grantee_name: 'li.na',
    target_type: 'dir',
    target_note_id: null,
    target_dir: '工作',
    level: 'read',
    created_at: 1,
  };
}

function renderSharedTree(initialPath = '/shared') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <QueryClientProvider client={client}>
        <SharedTree />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('SharedTree lazy loading', () => {
  it('does not request shared directories until the node is expanded', async () => {
    vi.spyOn(api, 'getShares').mockResolvedValue({
      items: [share()],
      page: 1,
      page_size: 100,
      has_more: false,
    });
    const getDirs = vi.spyOn(api, 'getDirs').mockImplementation(async (params) => {
      if (params.path === '工作') {
        return { items: [dirItem('工作/子目录', '子目录')] };
      }
      return { items: [dirItem('工作/子目录/更深', '更深')] };
    });

    renderSharedTree();

    await screen.findByText('工作');
    expect(getDirs).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /展开笔记本 · 工作/ }));
    await waitFor(() => {
      expect(getDirs).toHaveBeenCalledTimes(1);
    });
    expect(getDirs).toHaveBeenCalledWith(
      { scope: 'shared', share_id: 's1', path: '工作' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    await screen.findByText('子目录');
    expect(getDirs).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /展开笔记本 · 子目录/ }));
    await waitFor(() => {
      expect(getDirs).toHaveBeenCalledTimes(2);
    });
    expect(getDirs).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: 'shared', share_id: 's1', path: '工作/子目录' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    await screen.findByText('更深');
    expect(getDirs).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: /收起笔记本 · 工作/ }));
    expect(screen.queryByText('子目录')).toBeNull();
  });

  it('keeps single-note shares visible in the shared tree', async () => {
    vi.spyOn(api, 'getShares').mockResolvedValue({
      items: [
        {
          ...share(),
          share_id: 's-note',
          target_type: 'note',
          target_note_id: 'note-1',
          target_dir: null,
        },
      ],
      page: 1,
      page_size: 100,
      has_more: false,
    });

    renderSharedTree();

    await screen.findByText('zhang.wei · 共享笔记');
  });

  it('auto-expands the active shared path and only requests that branch', async () => {
    vi.spyOn(api, 'getShares').mockResolvedValue({
      items: [share()],
      page: 1,
      page_size: 100,
      has_more: false,
    });
    const getDirs = vi.spyOn(api, 'getDirs').mockImplementation(async (params) => {
      if (params.path === '工作') {
        return { items: [dirItem('工作/子目录', '子目录')] };
      }
      return { items: [] };
    });

    renderSharedTree('/shared?share=s1&dir=%E5%B7%A5%E4%BD%9C%2F%E5%AD%90%E7%9B%AE%E5%BD%95');

    await screen.findByText('工作');
    await screen.findByText('子目录');
    await waitFor(() => {
      expect(getDirs).toHaveBeenCalledTimes(2);
    });
    expect(getDirs).toHaveBeenNthCalledWith(
      1,
      { scope: 'shared', share_id: 's1', path: '工作' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(getDirs).toHaveBeenNthCalledWith(
      2,
      {
        scope: 'shared',
        share_id: 's1',
        path: '工作/子目录',
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
