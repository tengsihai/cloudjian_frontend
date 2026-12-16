import {
  cloneElement,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  key?: string;
  label?: ReactNode;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  type?: 'divider' | 'group';
  children?: MenuItem[];
}

export interface MenuProps {
  items?: MenuItem[];
  onClick?: (info: { key: string; domEvent: Event }) => void;
  /** 项很多的菜单（如图标选择器）才开启最大高度与滚动，普通菜单保持自适应。 */
  scrollable?: boolean;
  /** 自定义面板（如表格尺寸选择器），设置后忽略 `items`。 */
  content?: ReactNode;
}

export function Dropdown({
  menu,
  children,
  trigger,
  placement = 'bottomRight',
  open,
  onOpenChange,
}: {
  menu: MenuProps;
  children: ReactNode;
  trigger?: string[];
  placement?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = open ?? internalOpen;
  const triggerRef = useRef<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  // 悬浮触发：进入触发器即展开；离开后留一点时间给指针移进菜单。
  const hoverEnabled = trigger?.includes('hover') ?? false;
  const closeTimer = useRef<number | null>(null);
  const clearCloseTimer = () => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };
  const scheduleClose = () => {
    if (!hoverEnabled) return;
    clearCloseTimer();
    closeTimer.current = window.setTimeout(() => setOpen(false), 150);
  };
  useEffect(() => () => clearCloseTimer(), []);

  function setOpen(next: boolean) {
    onOpenChange?.(next);
    if (open === undefined) setInternalOpen(next);
    if (!next) setPosition(null);
  }

  useEffect(() => {
    if (!isOpen) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const close = () => setOpen(false);
    // 滚动菜单自身（如图标选择器）不应关闭菜单，只有页面其他区域滚动时才收起。
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    // 菜单挂在 body 上，而弹窗（Radix Dialog）会用 react-remove-scroll 在
    // document 上拦截「弹窗内容之外」的滚轮；菜单需要在自身节点截停事件，
    // 否则滚动条可见但滚轮完全无效。
    const menu = menuRef.current;
    const stopScrollLock = (event: Event) => event.stopPropagation();
    menu?.addEventListener('wheel', stopScrollLock, { passive: true });
    menu?.addEventListener('touchmove', stopScrollLock, { passive: true });
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      menu?.removeEventListener('wheel', stopScrollLock);
      menu?.removeEventListener('touchmove', stopScrollLock);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [isOpen, open]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const trigger = triggerRef.current;
    const menuEl = menuRef.current;
    if (!trigger || !menuEl) return;
    const rect = trigger.getBoundingClientRect();
    const menuRect = menuEl.getBoundingClientRect();
    const margin = 8;
    const offset = 6;
    const preferredTop = placement.startsWith('top')
      ? rect.top - menuRect.height - offset
      : rect.bottom + offset;
    const top = Math.min(
      Math.max(margin, preferredTop),
      window.innerHeight - menuRect.height - margin,
    );
    const preferredLeft = placement.endsWith('Left')
      ? rect.left
      : rect.right - menuRect.width;
    const left = Math.min(
      Math.max(margin, preferredLeft),
      window.innerWidth - menuRect.width - margin,
    );
    setPosition({ top, left });
  }, [isOpen, placement]);

  function toggle() {
    setOpen(!isOpen);
  }

  const triggerNode = isValidElement(children)
    ? cloneElement(
        children as ReactElement<{
          onClick?: (event: React.MouseEvent) => void;
          onMouseEnter?: (event: React.MouseEvent) => void;
          onMouseLeave?: (event: React.MouseEvent) => void;
        }>,
        {
          ref: (node: HTMLElement | null) => {
            triggerRef.current = node;
          },
          onClick: (event: React.MouseEvent) => {
            (children as ReactElement<{ onClick?: (event: React.MouseEvent) => void }>).props.onClick?.(event);
            if (event.defaultPrevented) return;
            clearCloseTimer();
            // 悬浮触发时点击只负责展开，避免鼠标还停在按钮上就被 toggle 关掉。
            if (hoverEnabled) setOpen(true);
            else toggle();
          },
          onMouseEnter: (event: React.MouseEvent) => {
            (children as ReactElement<{ onMouseEnter?: (event: React.MouseEvent) => void }>).props.onMouseEnter?.(event);
            if (!hoverEnabled) return;
            clearCloseTimer();
            setOpen(true);
          },
          onMouseLeave: (event: React.MouseEvent) => {
            (children as ReactElement<{ onMouseLeave?: (event: React.MouseEvent) => void }>).props.onMouseLeave?.(event);
            scheduleClose();
          },
        } as never,
      )
    : children;

  return (
    <>
      {triggerNode}
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-floating-layer="dropdown"
            className="lq-glass fixed z-[80] min-w-[180px] rounded-[10px] border border-[var(--separator)] p-1 shadow-[var(--shadow-menu)]"
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleClose}
            style={{
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
              // Dialog 打开时 body 会被设置 pointer-events:none；菜单挂在 body 上需要自行恢复点击。
              pointerEvents: 'auto',
              ...(menu.scrollable
                ? {
                    maxHeight: 'min(70vh, 480px)',
                    overflowY: 'auto' as const,
                    // 菜单是纵向列表，不需要横向滚动条。
                    overflowX: 'hidden' as const,
                    // 滚到菜单尽头时不要把滚动传给页面，避免页面滚动触发菜单关闭。
                    overscrollBehavior: 'contain' as const,
                  }
                : {}),
              visibility: position ? 'visible' : 'hidden',
            }}
          >
            {menu.content ??
              (menu.items ?? []).map((item, index) => renderItem(item, index, menu, () => setOpen(false)))}
          </div>,
          document.body,
        )}
    </>
  );
}

function renderItem(
  item: MenuItem,
  index: number,
  menu: MenuProps,
  close: () => void,
): ReactNode {
  if (item.type === 'divider') {
    return <div key={`sep-${index}`} className="my-1 h-px bg-[var(--separator)]" />;
  }
  if (item.type === 'group') {
    return (
      <div key={`group-${index}`}>
        {item.label ? (
          <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--label-2)]">{item.label}</div>
        ) : null}
        {(item.children ?? []).map((child, childIndex) =>
          renderItem(child, childIndex, menu, close),
        )}
      </div>
    );
  }
  return (
    <button
      key={item.key ?? `item-${index}`}
      type="button"
      role="menuitem"
      disabled={item.disabled}
      className={`flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[13px] disabled:cursor-not-allowed disabled:opacity-45 ${
        item.danger ? 'text-[var(--danger-ink)]' : 'text-[var(--label)]'
      } hover:bg-[var(--fill-3)]`}
      onClick={(event) => {
        // 菜单通过 portal 渲染，DOM 上不在触发按钮内部；这里必须停掉 React 合成事件，
        // 否则点击项会继续冒泡到所在的可点击行（例如侧栏笔记本书签），把导航覆盖掉。
        event.stopPropagation();
        if (!item.key) return;
        menu.onClick?.({ key: item.key, domEvent: event.nativeEvent });
        close();
      }}
    >
      {item.icon}
      {item.label}
    </button>
  );
}
