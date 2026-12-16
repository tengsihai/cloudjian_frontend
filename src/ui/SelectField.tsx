import { ChevronDown } from 'lucide-react';
import type { SelectHTMLAttributes } from 'react';

/**
 * 原生 select 的统一外壳：保留原生下拉行为，右侧箭头改用 lucide 图标。
 */
export function SelectField({
  className = 'lq-field',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="select-field">
      <select {...props} className={className}>
        {children}
      </select>
      <ChevronDown className="select-field-chevron" size={14} aria-hidden />
    </span>
  );
}
