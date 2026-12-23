import { api } from './api';
import { throwIfAborted } from './http';
import type { ApiOptions, ShareItem } from './types';

const SHARES_PAGE_SIZE = 100;
/** 防御后端异常（has_more 恒为 true）导致无限翻页：最多拉 50 页（5000 条）。 */
const SHARES_MAX_PAGES = 50;

export interface FetchAllSharesParams {
  scope?: 'incoming' | 'outgoing';
  target_type?: 'note' | 'dir';
  target_note_id?: string;
  target_dir?: string;
}

/**
 * 按 `has_more` 逐页拉全共享列表，避免固定 page_size 造成静默截断。
 * 共享过滤条件（target_type / target_note_id / target_dir）交给服务端执行。
 */
export async function fetchAllShares(
  params: FetchAllSharesParams = {},
  options?: ApiOptions,
): Promise<ShareItem[]> {
  const items: ShareItem[] = [];
  for (let page = 1; page <= SHARES_MAX_PAGES; page += 1) {
    throwIfAborted(options?.signal);
    const result = await api.getShares(
      { ...params, page, page_size: SHARES_PAGE_SIZE },
      { signal: options?.signal },
    );
    items.push(...result.items);
    if (!result.has_more || result.items.length === 0) break;
  }
  return items;
}

export function fetchAllIncomingShares(options?: ApiOptions): Promise<ShareItem[]> {
  return fetchAllShares({ scope: 'incoming' }, options);
}
