import type { ReactNode } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
} from 'vitrea-ui/dropdown';
import { Trigger as DropdownMenuTrigger } from '@radix-ui/react-dropdown-menu';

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
  const side = placement.startsWith('top') ? 'top' : 'bottom';
  const align = placement.endsWith('Left') ? 'start' : 'end';
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className="z-[60] min-w-[180px]"
        >
          {(menu.items ?? []).map((item, index) => renderItem(item, index, menu))}
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}

function renderItem(item: MenuItem, index: number, menu: MenuProps): ReactNode {
  if (item.type === 'divider') return <DropdownMenuSeparator key={`sep-${index}`} />;
  if (item.type === 'group') {
    return (
      <DropdownMenuGroup key={`group-${index}`}>
        {item.label ? <DropdownMenuLabel>{item.label}</DropdownMenuLabel> : null}
        {(item.children ?? []).map((child, childIndex) => renderItem(child, childIndex, menu))}
      </DropdownMenuGroup>
    );
  }
  return (
    <DropdownMenuItem
      key={item.key ?? `item-${index}`}
      disabled={item.disabled}
      className={item.danger ? 'text-[var(--red-text)]' : undefined}
      onSelect={(event) => {
        if (item.key) menu.onClick?.({ key: item.key, domEvent: event });
      }}
    >
      {item.icon}
      {item.label}
    </DropdownMenuItem>
  );
}
