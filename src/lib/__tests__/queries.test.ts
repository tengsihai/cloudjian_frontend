import { describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { fetchAllShares } from '../queries';
import type { ShareItem } from '../types';

function share(shareId: string): ShareItem {
  return {
    share_id: shareId,
    owner_uuid: 'u-me',
    owner_name: 'zhang.wei',
    grantee_uuid: 'u-li',
    grantee_name: 'li.na',
    target_type: 'dir',
    target_note_id: null,
    target_dir: '工作',
    level: 'read',
    created_at: 1,
  };
}

describe('fetchAllShares', () => {
  it('paginates until has_more is false and forwards server-side filters', async () => {
    const spy = vi
      .spyOn(api, 'getShares')
      .mockResolvedValueOnce({ items: [share('s1')], page: 1, page_size: 100, has_more: true })
      .mockResolvedValueOnce({ items: [share('s2')], page: 2, page_size: 100, has_more: false });

    const result = await fetchAllShares({
      scope: 'outgoing',
      target_type: 'dir',
      target_dir: '工作',
    });

    expect(result.map((item) => item.share_id)).toEqual(['s1', 's2']);
    expect(spy).toHaveBeenNthCalledWith(
      1,
      {
        scope: 'outgoing',
        target_type: 'dir',
        target_dir: '工作',
        page: 1,
        page_size: 100,
      },
      { signal: undefined },
    );
    expect(spy).toHaveBeenNthCalledWith(
      2,
      {
        scope: 'outgoing',
        target_type: 'dir',
        target_dir: '工作',
        page: 2,
        page_size: 100,
      },
      { signal: undefined },
    );
  });

  it('stops when a page is empty even if the server reports has_more', async () => {
    vi.spyOn(api, 'getShares').mockResolvedValue({
      items: [],
      page: 1,
      page_size: 100,
      has_more: true,
    });
    await expect(fetchAllShares({ scope: 'incoming' })).resolves.toEqual([]);
  });

  it('forwards the cancellation signal to each page request and stops when aborted', async () => {
    const controller = new AbortController();
    const spy = vi.spyOn(api, 'getShares').mockResolvedValueOnce({
      items: [share('s1')],
      page: 1,
      page_size: 100,
      has_more: true,
    });

    const promise = fetchAllShares({ scope: 'incoming' }, { signal: controller.signal });
    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenNthCalledWith(
      1,
      { scope: 'incoming', page: 1, page_size: 100 },
      { signal: controller.signal },
    );
  });

  it('caps pagination at 50 pages when has_more never clears', async () => {
    const spy = vi.spyOn(api, 'getShares').mockImplementation(async ({ page = 1 } = {}) => ({
      items: [share(`s${page}`)],
      page,
      page_size: 100,
      has_more: true,
    }));

    const result = await fetchAllShares({ scope: 'incoming' });

    expect(spy).toHaveBeenCalledTimes(50);
    expect(result).toHaveLength(50);
    expect(result[49].share_id).toBe('s50');
  });
});
