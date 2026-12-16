import type { ReactNode } from 'react';
import { Tooltip as Root, TooltipContent, TooltipProvider, TooltipTrigger } from 'vitrea-ui/tooltip';

export function Tooltip({
  title,
  children,
  open,
  onOpenChange,
  mouseEnterDelay = 0,
  placement: _placement,
  side,
}: {
  title?: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  mouseEnterDelay?: number;
  placement?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
}) {
  if (!title) return <>{children}</>;
  return (
    <TooltipProvider delayDuration={mouseEnterDelay * 1000}>
      <Root open={open} onOpenChange={onOpenChange}>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent side={side} sideOffset={6} className="app-tooltip">
          {title}
        </TooltipContent>
      </Root>
    </TooltipProvider>
  );
}
