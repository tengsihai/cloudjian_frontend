import { useEffect } from 'react';
import { ListTree, X } from 'lucide-react';
import { useI18n } from '../../app/useI18n';
import { Tooltip } from '../../ui';
import type { OutlineHeading } from '../../lib/markdown';

/**
 * 笔记大纲：固定在页面最右侧的悬浮入口 + 展开面板。
 * 面板保持展开支持连续跳转；点击入口、关闭按钮或按 Esc 收起。
 */
export function NoteOutline({
  open,
  headings,
  onToggle,
  onClose,
  onJump,
}: {
  open: boolean;
  headings: OutlineHeading[];
  onToggle: () => void;
  onClose: () => void;
  onJump: (heading: OutlineHeading, index: number) => void;
}) {
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const minLevel = headings.reduce((min, heading) => Math.min(min, heading.level), 6);

  return (
    <>
      <Tooltip title={t('笔记大纲')} side="left">
        <button
          type="button"
          className="note-outline-fab"
          aria-label={open ? t('收起笔记大纲') : t('展开笔记大纲')}
          aria-expanded={open}
          aria-controls="note-outline-panel"
          onClick={onToggle}
        >
          <ListTree size={18} />
        </button>
      </Tooltip>
      {open && (
        <aside id="note-outline-panel" className="note-outline-panel" aria-label={t('笔记大纲')}>
          <div className="note-outline-head">
            <span className="note-outline-title">{t('笔记大纲')}</span>
            <button
              type="button"
              className="note-outline-close"
              aria-label={t('关闭')}
              title={t('关闭')}
              onClick={onClose}
            >
              <X size={14} />
            </button>
          </div>
          {headings.length === 0 ? (
            <p className="note-outline-empty">{t('当前笔记没有标题')}</p>
          ) : (
            <nav className="note-outline-list" aria-label={t('笔记大纲')}>
              {headings.map((heading, index) => {
                const text = heading.text || t('空标题');
                return (
                  <button
                    key={`${heading.line}-${index}`}
                    type="button"
                    className="note-outline-item"
                    style={{ paddingLeft: 8 + (heading.level - minLevel) * 12 }}
                    title={text}
                    onClick={() => onJump(heading, index)}
                  >
                    {text}
                  </button>
                );
              })}
            </nav>
          )}
        </aside>
      )}
    </>
  );
}
