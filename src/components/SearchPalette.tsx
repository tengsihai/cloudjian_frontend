import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Clock, Search } from 'lucide-react';
import { api } from '../lib/api';
import { canNavigate } from '../lib/events';
import type { SearchHit } from '../lib/types';
import { sharedLocation } from '../lib/paths';
import { storageGet, storageSet } from '../lib/storage';
import { useAuth } from '../app/AuthContext';
import { useI18n } from '../app/useI18n';

const RECENT_SEARCH_PREFIX = 'cloudjian.search.recent.';
const MAX_RECENT_SEARCHES = 8;
const MIN_QUERY_LENGTH = 2;
const IS_MAC_PLATFORM =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(`${navigator.platform} ${navigator.userAgent}`);

/** 与后端搜索关键词归一（NFC、全角空格转半角、去首尾空白）保持同一口径。 */
export function normalizeSearchQuery(value: string): string {
  return value.normalize('NFC').replace(/\u3000/g, ' ').trim();
}

export function isSearchQueryReady(value: string): boolean {
  return Array.from(normalizeSearchQuery(value)).length >= MIN_QUERY_LENGTH;
}

function recentSearchKey(userUuid: string): string {
  return `${RECENT_SEARCH_PREFIX}${encodeURIComponent(userUuid || 'anonymous')}`;
}

function loadRecentSearches(userUuid: string): string[] {
  try {
    const raw = storageGet(recentSearchKey(userUuid));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function saveRecentSearch(userUuid: string, term: string): string[] {
  const next = [term, ...loadRecentSearches(userUuid).filter((item) => item !== term)].slice(0, MAX_RECENT_SEARCHES);
  // localStorage 不可用时仅在本次打开期间保留
  storageSet(recentSearchKey(userUuid), JSON.stringify(next));
  return next;
}

export function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { session } = useAuth();
  const userUuid = session?.user.user_uuid ?? '';
  const { t } = useI18n();
  const groupLabel: Record<SearchHit['origin'], string> = {
    own: t('笔记'),
    shared: t('共享给我'),
    public: t('分享'),
  };
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [value, setValue] = useState('');
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const [recentUser, setRecentUser] = useState('');

  useEffect(() => {
    if (!open) {
      setValue('');
      setQ('');
      setActive(0);
      setRecent([]);
      setRecentUser('');
      return undefined;
    }
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setRecent(loadRecentSearches(userUuid));
    setRecentUser(userUuid);
    const id = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => {
      window.clearTimeout(id);
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [open, userUuid]);

  useEffect(() => {
    const id = window.setTimeout(() => setQ(value.trim()), 180);
    return () => window.clearTimeout(id);
  }, [value]);

  const searchReady = isSearchQueryReady(q);
  const search = useInfiniteQuery({
    queryKey: ['search', q],
    queryFn: ({ pageParam, signal }) => api.search(q, pageParam, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last, allPages) =>
      last.has_more && last.items.length > 0 ? allPages.length + 1 : undefined,
    enabled: open && searchReady,
    retry: false,
  });

  const flat = useMemo(() => {
    const seen = new Set<string>();
    const hits: SearchHit[] = [];
    for (const page of search.data?.pages ?? []) {
      for (const hit of page.items) {
        const key = `${hit.origin}-${hit.note_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push(hit);
      }
    }
    return hits;
  }, [search.data]);
  // 切换账号后尚未执行加载 effect 时不展示上一账号留在 state 里的最近搜索词。
  const visibleRecent = recentUser === userUuid ? recent : [];

  useEffect(() => {
    setActive(0);
  }, [q]);

  const openHit = useCallback(
    (hit: SearchHit) => {
      if (!canNavigate()) return;
      const term = q.trim();
      if (term) setRecent(saveRecentSearch(userUuid, term));
      onClose();
      if (hit.origin === 'own') {
        navigate(`/notes/${hit.note_id}?dir=${encodeURIComponent(hit.category_path)}`);
      } else if (hit.origin === 'shared') {
        navigate(`/shared/${hit.note_id}?share=${hit.share_id ?? ''}`);
      } else if (hit.public_token) {
        navigate(`/p/${hit.public_token}`);
      }
    },
    [q, userUuid, onClose, navigate],
  );

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab') {
        const panel = panelRef.current;
        if (!panel) return;
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.getClientRects().length > 0);
        if (focusables.length === 0) {
          event.preventDefault();
          panel.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const current = document.activeElement;
        if (!panel.contains(current)) {
          event.preventDefault();
          first.focus();
          return;
        }
        if (event.shiftKey && current === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && current === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActive((prev) => (flat.length ? (prev + 1) % flat.length : 0));
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActive((prev) => (flat.length ? (prev - 1 + flat.length) % flat.length : 0));
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        const hit = flat[active];
        if (hit) openHit(hit);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, flat, active, openHit]);

  function pickRecent(term: string) {
    setValue(term);
    setQ(term);
    setRecent(saveRecentSearch(userUuid, term));
    inputRef.current?.focus();
  }

  if (!open) return null;

  let lastOrigin: SearchHit['origin'] | null = null;
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="palette" role="dialog" aria-modal="true" ref={panelRef} tabIndex={-1}>
        <div className="palette-input">
          <Search size={16} aria-hidden />
          <input
            ref={inputRef}
            value={value}
            placeholder={t('搜索标题和正文…')}
            onChange={(event) => setValue(event.target.value)}
          />
          <span className="kbd">Esc</span>
        </div>
        <div className="palette-body">
          {!q && (
            <div className="palette-initial">
              {visibleRecent.length > 0 ? (
                <>
                  <div className="palette-grp">{t('最近搜索')}</div>
                  {visibleRecent.map((term) => (
                    <button
                      key={term}
                      type="button"
                      className="palette-row palette-recent-row"
                      onClick={() => pickRecent(term)}
                    >
                      <Clock size={14} aria-hidden />
                      <span>{term}</span>
                    </button>
                  ))}
                </>
              ) : (
                <p className="caption palette-hint">{t('输入关键词搜索我的、共享的和分享的笔记')}</p>
              )}
              <p className="caption palette-hint">
                {t('按 {key} 可随时打开全局搜索', { key: IS_MAC_PLATFORM ? '⌘ K' : 'Ctrl K' })}
              </p>
            </div>
          )}
          {q && !searchReady && (
            <p className="caption palette-hint" style={{ padding: '18px 12px' }}>
              {t('至少输入 2 个字符')}
            </p>
          )}
          {searchReady && search.isLoading && (
            <p className="caption" style={{ padding: '18px 12px' }}>{t('搜索中…')}</p>
          )}
          {searchReady && search.isError && !search.data && (
            <p className="caption" style={{ padding: '18px 12px', color: 'var(--danger)' }}>{t('搜索失败，请稍后重试')}</p>
          )}
          {searchReady && search.data && flat.length === 0 && (
            <p className="caption" style={{ padding: '18px 12px' }}>{t('没有找到「{q}」相关的内容', { q })}</p>
          )}
          {flat.map((hit, index) => {
            const header = hit.origin !== lastOrigin ? groupLabel[hit.origin] : null;
            lastOrigin = hit.origin;
            return (
              <div key={`${hit.origin}-${hit.note_id}`}>
                {header && <div className="palette-grp">{header}</div>}
                <button
                  type="button"
                  className={`palette-row${index === active ? ' on' : ''}`}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => openHit(hit)}
                >
                  <div className="t">
                    <b>{highlight(hit.title, q)}</b>
                    <span>
                      {hit.origin === 'own'
                        ? hit.relative_path || t('未分类')
                        : hit.origin === 'shared'
                          ? `${hit.owner_name ?? ''} · ${sharedLocation(hit.relative_path, hit.share_root_name, t('共享笔记'))}`
                          : `${t('分享')} · ${hit.owner_name ?? ''}`}
                    </span>
                  </div>
                  {hit.origin === 'shared' && (
                    <span className={`badge ${hit.level === 'edit' ? 'ok' : 'warn'}`}>
                      {hit.level === 'edit' ? t('可编辑') : t('只读')}
                    </span>
                  )}
                  {hit.origin === 'public' && <span className="badge info">{t('分享')}</span>}
                </button>
              </div>
            );
          })}
          {searchReady && flat.length > 0 && search.hasNextPage && (
            <div className="palette-more">
              {search.isFetchNextPageError && (
                <p className="caption palette-more-error">{t('搜索失败，请稍后重试')}</p>
              )}
              <button
                type="button"
                className="palette-more-btn"
                disabled={search.isFetchingNextPage}
                onClick={() => void search.fetchNextPage()}
              >
                {search.isFetchingNextPage ? t('加载中…') : t('加载更多结果')}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function highlight(text: string, q: string) {
  if (!q) return text;
  const index = text.toLowerCase().indexOf(q.toLowerCase());
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + q.length)}</mark>
      {text.slice(index + q.length)}
    </>
  );
}
