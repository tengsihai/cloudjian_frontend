import { useEffect, useState, type ReactNode } from 'react';
import { Tooltip as Root, TooltipContent, TooltipProvider, TooltipTrigger } from 'vitrea-ui/tooltip';

export function Tooltip({
  title,
  children,
  open,
  onOpenChange,
  disabled = false,
  mouseEnterDelay = 0,
  placement: _placement,
  side,
}: {
  title?: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  mouseEnterDelay?: number;
  placement?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
}) {
  const [innerOpen, setInnerOpen] = useState(false);

  useEffect(() => {
    if (disabled) setInnerOpen(false);
  }, [disabled]);

  if (!title) return <>{children}</>;

  // 始终以受控方式驱动 Radix Tooltip，避免 open 在 undefined 与布尔值之间切换触发
  // controlled/uncontrolled 警告；disabled 时关闭提示并忽略新的打开请求。
  const isOpen = !disabled && (open ?? innerOpen);
  const handleOpenChange = (next: boolean) => {
    if (disabled) return;
    if (open === undefined) setInnerOpen(next);
    onOpenChange?.(next);
  };

  return (
    <TooltipProvider delayDuration={mouseEnterDelay * 1000}>
      <Root open={isOpen} onOpenChange={handleOpenChange}>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent side={side} sideOffset={6} className="app-tooltip">
          {title}
        </TooltipContent>
      </Root>
    </TooltipProvider>
  );
}
