import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Button } from './Button';

export function IconButton({
  label,
  children,
  className,
  size = 'sm',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  children: ReactNode;
  size?: 'sm' | 'xs' | 'icon';
}) {
  return (
    <Button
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
}
