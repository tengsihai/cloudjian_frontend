import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../app/useI18n';

interface ModalProps {
  open: boolean;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number | string;
  className?: string;
  layer?: number;
  onClose?: () => void;
  dismissible?: boolean;
}

export function Modal({
  open,
  title,
  children,
  footer,
  width = 460,
  className,
  layer = 41,
  onClose,
  dismissible = true,
}: ModalProps) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dismissible) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, dismissible, onClose]);

  if (!open) return null;
  return createPortal(
    <>
      <div className="scrim" style={{ zIndex: layer - 1 }} onClick={dismissible ? onClose : undefined} />
      <div
        className={className ? `modal ${className}` : 'modal'}
        style={{ width, zIndex: layer }}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <span className="sp" />
          {dismissible && (
            <button type="button" className="icon-btn" aria-label={t('关闭')} onClick={onClose}>
              ✕
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </>,
    document.body,
  );
}

interface DrawerProps {
  open: boolean;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'narrow' | 'normal' | 'wide';
  onClose: () => void;
}

export function Drawer({ open, title, children, footer, size = 'normal', onClose }: DrawerProps) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const cls = size === 'narrow' ? 'drawer narrow' : size === 'wide' ? 'drawer wide' : 'drawer';
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <aside className={cls} role="dialog" aria-modal="true">
        <div className="drawer-head">
          <h2>{title}</h2>
          <span className="sp" />
          <button type="button" className="icon-btn" aria-label={t('关闭')} onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </aside>
    </>,
    document.body,
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmText: string;
  danger?: boolean;
  busy?: boolean;
  layer?: number;
  requireText?: string;
  typed?: string;
  onTyped?: (value: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmText,
  danger = true,
  busy = false,
  layer,
  requireText,
  typed = '',
  onTyped,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const { t } = useI18n();
  const blocked = !!requireText && typed !== requireText;
  return (
    <Modal
      open={open}
      title={title}
      width={420}
      layer={layer}
      onClose={busy ? undefined : onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {t('取消')}
          </button>
          <button
            type="button"
            className={danger ? 'btn primary' : 'btn primary'}
            style={danger ? { background: 'var(--danger)', borderColor: 'var(--danger)' } : undefined}
            disabled={blocked || busy}
            onClick={onConfirm}
          >
            {busy ? t('处理中…') : confirmText}
          </button>
        </>
      }
    >
      <div style={{ color: 'var(--ink-2)', fontSize: 13.5, lineHeight: 1.7 }}>{body}</div>
      {requireText && (
        <div style={{ marginTop: 14 }}>
          <label className="label" htmlFor="confirm-text">
            {t('输入「{text}」确认', { text: requireText })}
          </label>
          <input
            id="confirm-text"
            className="field"
            value={typed}
            autoFocus
            onChange={(event) => onTyped?.(event.target.value)}
          />
        </div>
      )}
    </Modal>
  );
}
