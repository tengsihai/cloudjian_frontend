import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, PanelRight } from 'lucide-react';
import { useI18n } from '../../app/useI18n';
import { Tooltip } from '../../ui';
import type { OutlineHeading } from '../../lib/markdown';

interface OutlineNode {
  heading: OutlineHeading;
  index: number;
  key: string;
  children: OutlineNode[];
}

interface VisibleOutlineNode {
  node: OutlineNode;
  hasChildren: boolean;
  collapsed: boolean;
}

interface OutlineLayout {
  /** 大纲在编辑器主区域内距顶部的偏移（px），始终位于工具栏下方。 */
  top: number;
  /** 悬浮面板相对视口的顶部位置，位于工具栏下方。 */
  panelTop: number;
  /** 悬浮面板相对视口的右侧位置。 */
  panelRight: number;
  /** 悬浮面板最大高度，底边不超过编辑区底部。 */
  panelMaxHeight: number;
}

function buildOutlineTree(headings: OutlineHeading[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  headings.forEach((heading, index) => {
    const node: OutlineNode = {
      heading,
      index,
      key: `${index}:${heading.level}:${heading.text}`,
      children: [],
    };
    while (stack.length && stack[stack.length - 1].heading.level >= heading.level) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else roots.push(node);
    stack.push(node);
  });
  return roots;
}

/**
 * 笔记大纲：编辑器右侧滚动条旁的横杠轨道 + 工具栏下方悬浮面板。
 * 悬浮 / 聚焦横杠以 fixed 浮层展开面板；「显示大纲」固定为四栏；「全部折叠 / 全部展开」切换层级。
 * 大纲第一条为笔记名，点击回到笔记顶部。
 */
export function NoteOutline({
  headings,
  title,
  lineCount,
  pinned,
  onPinnedChange,
  onJump,
  onJumpTop,
  toolbarRef,
  mainRef,
}: {
  headings: OutlineHeading[];
  title: string;
  lineCount: number;
  pinned: boolean;
  onPinnedChange: (pinned: boolean) => void;
  onJump: (heading: OutlineHeading, index: number) => void;
  onJumpTop: () => void;
  toolbarRef: RefObject<HTMLDivElement | null>;
  mainRef: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [layout, setLayout] = useState<OutlineLayout>({
    top: 8,
    panelTop: 8,
    panelRight: 32,
    panelMaxHeight: 0,
  });
  const layerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const hideTimer = useRef<number | null>(null);

  const tree = useMemo(() => buildOutlineTree(headings), [headings]);
  const minLevel = useMemo(
    () => headings.reduce((min, heading) => Math.min(min, heading.level), 6),
    [headings],
  );
  const collapsibleKeys = useMemo(() => {
    const keys = new Set<string>();
    const walk = (nodes: OutlineNode[]) => {
      nodes.forEach((node) => {
        if (node.children.length > 0) keys.add(node.key);
        walk(node.children);
      });
    };
    walk(tree);
    return keys;
  }, [tree]);
  const allCollapsed =
    collapsibleKeys.size > 0 && Array.from(collapsibleKeys).every((key) => collapsed.has(key));
  const visibleNodes = useMemo(() => {
    const result: VisibleOutlineNode[] = [];
    const walk = (nodes: OutlineNode[]) => {
      nodes.forEach((node) => {
        const hasChildren = node.children.length > 0;
        const isCollapsed = collapsed.has(node.key);
        result.push({ node, hasChildren, collapsed: isCollapsed });
        if (hasChildren && !isCollapsed) walk(node.children);
      });
    };
    walk(tree);
    return result;
  }, [tree, collapsed]);

  const cancelHide = useCallback(() => {
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);
  const show = useCallback(() => {
    cancelHide();
    setOpen(true);
  }, [cancelHide]);
  const scheduleHide = useCallback(() => {
    cancelHide();
    hideTimer.current = window.setTimeout(() => {
      hideTimer.current = null;
      setOpen(false);
    }, 160);
  }, [cancelHide]);
  useEffect(() => cancelHide, [cancelHide]);

  useEffect(() => {
    if (headings.length === 0) setOpen(false);
  }, [headings.length]);

  useEffect(() => {
    if (pinned) {
      cancelHide();
      setOpen(false);
    }
  }, [pinned, cancelHide]);

  useEffect(() => {
    setCollapsed((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set<string>();
      const walk = (nodes: OutlineNode[]) => {
        nodes.forEach((node) => {
          valid.add(node.key);
          walk(node.children);
        });
      };
      walk(tree);
      const next = new Set(Array.from(prev).filter((key) => valid.has(key)));
      return next.size === prev.size ? prev : next;
    });
  }, [tree]);

  useEffect(() => {
    if (!open || pinned) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (layerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open, pinned]);

  const updateLayout = useCallback(() => {
    const main = mainRef.current;
    const toolbar = toolbarRef.current;
    if (!main || !toolbar) return;
    const mainRect = main.getBoundingClientRect();
    const toolbarRect = toolbar.getBoundingClientRect();
    if (mainRect.width === 0 || mainRect.height === 0) return;
    const top = Math.max(8, Math.round(toolbarRect.bottom - mainRect.top + 8));
    const panelTop = Math.max(8, Math.round(toolbarRect.bottom + 8));
    const panelRight = Math.max(8, Math.round(window.innerWidth - mainRect.right + 42));
    const panelMaxHeight = Math.max(0, Math.floor(mainRect.bottom - panelTop - 16));
    setLayout((prev) =>
      prev.top === top &&
      prev.panelTop === panelTop &&
      prev.panelRight === panelRight &&
      prev.panelMaxHeight === panelMaxHeight
        ? prev
        : { top, panelTop, panelRight, panelMaxHeight },
    );
  }, [mainRef, toolbarRef]);

  const hasHeadings = headings.length > 0;
  useLayoutEffect(() => {
    if (!hasHeadings) return undefined;
    updateLayout();
    const main = mainRef.current;
    const scroller = main?.querySelector<HTMLElement>('.editor-scroll');
    scroller?.addEventListener('scroll', updateLayout, { passive: true });
    window.addEventListener('resize', updateLayout);
    const toolbar = toolbarRef.current;
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateLayout) : null;
    if (observer) {
      if (main) observer.observe(main);
      if (toolbar) observer.observe(toolbar);
    }
    return () => {
      scroller?.removeEventListener('scroll', updateLayout);
      window.removeEventListener('resize', updateLayout);
      observer?.disconnect();
    };
  }, [hasHeadings, mainRef, toolbarRef, updateLayout]);

  useLayoutEffect(() => {
    if (open && !pinned) updateLayout();
  }, [open, pinned, updateLayout]);

  const toggleCollapseAll = () => {
    if (allCollapsed) {
      setCollapsed(new Set());
      return;
    }
    setCollapsed(new Set(collapsibleKeys));
  };

  const toggleNode = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // 笔记没有可用标题时隐藏轨道与面板。
  if (headings.length === 0) return null;

  const header = (
    <div className="note-outline-head">
      <span className="note-outline-title">{t('笔记大纲')}</span>
      <Tooltip title={pinned ? t('取消固定大纲') : t('显示大纲')}>
        <button
          type="button"
          className={`note-outline-icon${pinned ? ' on' : ''}`}
          aria-label={pinned ? t('取消固定大纲') : t('显示大纲')}
          aria-pressed={pinned}
          onClick={() => onPinnedChange(!pinned)}
        >
          <PanelRight size={15} aria-hidden />
        </button>
      </Tooltip>
      <Tooltip title={allCollapsed ? t('全部展开') : t('全部折叠')}>
        <button
          type="button"
          className={`note-outline-icon${allCollapsed ? ' on' : ''}`}
          aria-label={allCollapsed ? t('全部展开') : t('全部折叠')}
          disabled={collapsibleKeys.size === 0}
          onClick={toggleCollapseAll}
        >
          {allCollapsed ? (
            <ChevronsUpDown size={15} aria-hidden />
          ) : (
            <ChevronsDownUp size={15} aria-hidden />
          )}
        </button>
      </Tooltip>
    </div>
  );

  const list = (
    <nav className="note-outline-list" aria-label={t('笔记大纲')}>
      <button
        type="button"
        className="note-outline-item note-outline-root"
        title={title}
        onClick={onJumpTop}
      >
        {title}
      </button>
      {visibleNodes.map(({ node, hasChildren, collapsed: isCollapsed }) => {
        const text = node.heading.text || t('空标题');
        const paddingLeft = 8 + Math.max(0, node.heading.level - minLevel) * 12;
        return (
          <div className="note-outline-row" key={node.key} style={{ paddingLeft }}>
            {hasChildren ? (
              <button
                type="button"
                className="note-outline-caret"
                aria-label={isCollapsed ? t('展开子标题') : t('折叠子标题')}
                title={isCollapsed ? t('展开子标题') : t('折叠子标题')}
                aria-expanded={!isCollapsed}
                onClick={() => toggleNode(node.key)}
              >
                {isCollapsed ? (
                  <ChevronRight size={13} aria-hidden />
                ) : (
                  <ChevronDown size={13} aria-hidden />
                )}
              </button>
            ) : (
              <span className="note-outline-caret-spacer" aria-hidden />
            )}
            <button
              type="button"
              className="note-outline-item"
              title={text}
              onClick={() => onJump(node.heading, node.index)}
            >
              {text}
            </button>
          </div>
        );
      })}
    </nav>
  );

  if (pinned) {
    return (
      <aside
        className="note-outline-column"
        aria-label={t('笔记大纲')}
        style={{ top: layout.top }}
      >
        {header}
        {list}
      </aside>
    );
  }

  return (
    <>
      <div className="note-outline-layer" ref={layerRef}>
        <div
          className="note-outline-rail"
          role="group"
          aria-label={t('笔记大纲')}
          style={{ top: layout.top }}
        >
          {headings.map((heading, index) => {
            const ratio = Math.min(1, Math.max(0, (heading.line - 1) / Math.max(1, lineCount - 1)));
            const top = 2 + ratio * 96;
            const label = heading.text || t('空标题');
            const markWidth = Math.min(20, Math.max(6, Math.round(6 + Array.from(label).length * 1.3)));
            return (
              <button
                key={`${index}:${heading.level}:${heading.text}`}
                type="button"
                className="note-outline-mark"
                style={{ top: `${top}%`, '--outline-mark-width': `${markWidth}px` } as CSSProperties}
                aria-label={label}
                onMouseEnter={show}
                onMouseLeave={scheduleHide}
                onFocus={show}
                onClick={() => onJump(heading, index)}
              />
            );
          })}
        </div>
      </div>
      {open &&
        createPortal(
          <aside
            ref={panelRef}
            className="note-outline-panel"
            aria-label={t('笔记大纲')}
            style={{
              top: layout.panelTop,
              right: layout.panelRight,
              maxHeight: layout.panelMaxHeight,
            }}
            onMouseEnter={show}
            onMouseLeave={scheduleHide}
          >
            {header}
            {list}
          </aside>,
          document.body,
        )}
    </>
  );
}
