import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditorView } from '@codemirror/view';
import { SearchCursor } from '@codemirror/search';
import { X } from 'lucide-react';
import { Button } from '../../ui';
import { useI18n } from '../../app/useI18n';
import { setFindMatches } from '../../lib/findHighlight';

type Match = { from: number; to: number };

/** 在 CodeMirror 文档里收集全部匹配；正文搜索固定忽略大小写。 */
function collectMatches(view: EditorView, query: string): Match[] {
  const matches: Match[] = [];
  const cursor = new SearchCursor(
    view.state.doc,
    query,
    0,
    view.state.doc.length,
    (text) => text.toLowerCase(),
  );
  while (!cursor.next().done) matches.push({ from: cursor.value.from, to: cursor.value.to });
  return matches;
}

/**
 * 正文查找 / 替换浮窗：固定在编辑区右上角，只做查找、替换、上一个 / 下一个。
 * 匹配高亮由 CodeMirror 的 search 扩展负责。
 */
export function FindPopover({
  open,
  view,
  content,
  onClose,
}: {
  open: boolean;
  view: EditorView | null;
  content: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'find' | 'replace'>('find');
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [current, setCurrent] = useState(0);
  const [pos, setPos] = useState<{ top: number; right: number; width: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastQuery = useRef('');

  // 浮窗挂到 body 上并用 fixed 定位：正文滚动时保持不动。
  useLayoutEffect(() => {
    if (!open) return undefined;
    const update = () => {
      const body = document.querySelector('.editor-body');
      if (!body) return;
      const rect = body.getBoundingClientRect();
      setPos({
        top: Math.max(60, rect.top + 10),
        right: Math.max(12, window.innerWidth - rect.right + 24),
        width: Math.max(260, Math.min(560, rect.width - 48)),
      });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open]);

  const matches = useMemo(
    () => (open && view && query.trim() ? collectMatches(view, query.trim()) : []),
    [open, view, query, content],
  );

  // 打开时聚焦并全选输入框；Esc 关闭。
  useEffect(() => {
    if (!open) return undefined;
    inputRef.current?.focus();
    inputRef.current?.select();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // 把匹配范围推给编辑器高亮；查询变化时选中第一个匹配。
  useEffect(() => {
    if (!view) return;
    view.dispatch({
      effects: setFindMatches.of(
        open ? matches.map((match, index) => ({ ...match, current: index === current })) : [],
      ),
    });
    if (!open) {
      lastQuery.current = '';
      return;
    }
    const activeQuery = query.trim();
    if (activeQuery && activeQuery !== lastQuery.current && matches.length) {
      setCurrent(0);
      view.dispatch({
        selection: { anchor: matches[0].from, head: matches[0].to },
        effects: EditorView.scrollIntoView(matches[0].from, { y: 'center' }),
      });
    } else if (current >= matches.length) {
      setCurrent(matches.length ? matches.length - 1 : 0);
    }
    lastQuery.current = activeQuery;
  }, [open, view, query, content, matches, current]);

  if (!open || !view) return null;

  function select(index: number) {
    if (!view || !matches.length) return;
    const next = ((index % matches.length) + matches.length) % matches.length;
    const match = matches[next];
    setCurrent(next);
    view.dispatch({
      selection: { anchor: match.from, head: match.to },
      effects: EditorView.scrollIntoView(match.from, { y: 'center' }),
    });
  }

  function replaceCurrent() {
    if (!view) return;
    const match = matches[current];
    if (!match) return;
    view.dispatch({
      changes: { from: match.from, to: match.to, insert: replacement },
      selection: { anchor: match.from + replacement.length },
    });
  }

  function replaceAll() {
    if (!view || !matches.length) return;
    view.dispatch({
      changes: matches.map((match) => ({ from: match.from, to: match.to, insert: replacement })),
    });
  }

  const count = query.trim() ? `${matches.length ? Math.min(current + 1, matches.length) : 0}/${matches.length}` : '';

  return createPortal(
    <div
      className="find-popover"
      role="dialog"
      aria-label={t('查找')}
      style={{
        top: pos?.top ?? 0,
        right: pos?.right ?? 0,
        width: pos?.width ?? 560,
        visibility: pos ? 'visible' : 'hidden',
      }}
    >
      <div className="find-head">
        <div className="find-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'find'}
            className={tab === 'find' ? 'on' : ''}
            onClick={() => setTab('find')}
          >
            {t('查找')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'replace'}
            className={tab === 'replace' ? 'on' : ''}
            onClick={() => setTab('replace')}
          >
            {t('替换')}
          </button>
        </div>
        <button type="button" className="find-close" aria-label={t('关闭')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="find-body">
        <div className="find-field">
          <input
            ref={inputRef}
            value={query}
            placeholder={t('查找')}
            aria-label={t('查找')}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              select(current + (event.shiftKey ? -1 : 1));
            }}
          />
          {count && <span className="find-count">{count}</span>}
        </div>

        {tab === 'replace' && (
          <>
            <label className="find-label" htmlFor="find-replace">{t('替换为')}</label>
            <input
              id="find-replace"
              className="find-replace"
              value={replacement}
              placeholder={t('请输入')}
              onChange={(event) => setReplacement(event.target.value)}
            />
          </>
        )}

        <div className="find-actions">
          {tab === 'replace' && (
            <>
              <Button type="button" variant="secondary" size="sm" disabled={!matches.length} onClick={replaceAll}>
                {t('全部替换')}
              </Button>
              <Button type="button" variant="secondary" size="sm" disabled={!matches.length} onClick={replaceCurrent}>
                {t('替换')}
              </Button>
            </>
          )}
          <Button type="button" variant="secondary" size="sm" disabled={!matches.length} onClick={() => select(current - 1)}>
            {t('上一个')}
          </Button>
          <Button type="button" variant="secondary" size="sm" disabled={!matches.length} onClick={() => select(current + 1)}>
            {t('下一个')}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
