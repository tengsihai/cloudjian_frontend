import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Button } from './Button';

export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string;
    children: ReactNode;
    size?: 'sm' | 'xs' | 'icon';
  }
>(function IconButton({ label, children, className, size = 'sm', ...props }, ref) {
  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size={size}
      aria-label={label}
      title={label}
      className={`!h-7 !w-7 !p-0 ${className ?? ''}`}
      {...props}
    >
      {children}
    </Button>
  );
});
