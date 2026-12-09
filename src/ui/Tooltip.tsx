import type { ReactNode } from 'react';
import { Tooltip as Root, TooltipContent, TooltipProvider, TooltipTrigger } from 'vitrea-ui/tooltip';

export function Tooltip({
  title,
  children,
  open,
  onOpenChange,
  mouseEnterDelay = 0,
  placement: _placement,
}: {
  title?: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  mouseEnterDelay?: number;
  placement?: string;
}) {
  if (!title) return <>{children}</>;
  return (
    <TooltipProvider delayDuration={mouseEnterDelay * 1000}>
      <Root open={open} onOpenChange={onOpenChange}>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent sideOffset={6} className="lq-glass rounded-[10px] px-3 py-1.5 text-sm z-50">
          {title}
        </TooltipContent>
      </Root>
    </TooltipProvider>
  );
}
