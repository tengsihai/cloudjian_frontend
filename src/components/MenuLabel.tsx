import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

/**
 * 下拉选项统一样式：对号固定在最左侧占位，文字统一左对齐。
 * 未选中的选项也保留同样的勾选列宽，避免文字因是否有对号而左右跳动。
 */
export function MenuLabel({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span className="menu-label">
      <span className="menu-check" aria-hidden={!active}>
        {active ? <Check size={13} aria-hidden /> : null}
      </span>
      <span className="menu-text">{children}</span>
    </span>
  );
}
