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
}

export function Dropdown({
  menu,
  children,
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
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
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

  const trigger = isValidElement(children)
    ? cloneElement(children as ReactElement<{ onClick?: (event: React.MouseEvent) => void }>, {
        ref: (node: HTMLElement | null) => {
          triggerRef.current = node;
        },
        onClick: (event: React.MouseEvent) => {
          (children as ReactElement<{ onClick?: (event: React.MouseEvent) => void }>).props.onClick?.(event);
          if (!event.defaultPrevented) toggle();
        },
      } as never)
    : children;

  return (
    <>
      {trigger}
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="lq-glass fixed z-[60] min-w-[180px] rounded-[10px] border border-[var(--separator)] p-1 shadow-[var(--shadow-menu)]"
            style={{
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
              visibility: position ? 'visible' : 'hidden',
            }}
          >
            {(menu.items ?? []).map((item, index) => renderItem(item, index, menu, () => setOpen(false)))}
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
