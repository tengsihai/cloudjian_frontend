import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Button as VitreaButton } from 'vitrea-ui/button';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'tinted';
export type ButtonSize = 'lg' | 'default' | 'sm' | 'xs' | 'icon';

const VARIANT_MAP: Record<ButtonVariant, 'default' | 'secondary' | 'ghost' | 'destructive' | 'tinted'> = {
  primary: 'default',
  secondary: 'secondary',
  ghost: 'ghost',
  danger: 'destructive',
  tinted: 'tinted',
};

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
    children?: ReactNode;
  }
>(function Button({ variant = 'secondary', size = 'sm', className, children, ...props }, ref) {
  return (
    <VitreaButton ref={ref} variant={VARIANT_MAP[variant]} size={size} className={className} {...props}>
      {children}
    </VitreaButton>
  );
});
