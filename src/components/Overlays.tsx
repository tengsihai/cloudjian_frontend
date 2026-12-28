import type { ComponentProps, ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'vitrea-ui/dialog';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from 'vitrea-ui/sheet';
import { useI18n } from '../app/useI18n';
import { Button } from '../ui';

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
  /** 允许弹窗忽略来自浮层（下拉菜单、嵌套弹窗）的 outside 交互。 */
  onInteractOutside?: ComponentProps<typeof DialogContent>['onInteractOutside'];
  /** 全屏内容层（图片灯箱）：隐藏标题栏与正文内边距，标题只保留给屏幕阅读器。 */
  bare?: boolean;
}

export function Modal({
  open,
  title,
  children,
  footer,
  width = 460,
  className,
  // vitrea 的 scrim 固定 z-50；弹层必须高于它，否则遮罩会盖住内容、无法点击。
  layer = 60,
  onClose,
  dismissible = true,
  onInteractOutside,
  bare = false,
}: ModalProps) {
  const contentClassName = [className, bare ? 'modal-bare' : ''].filter(Boolean).join(' ') || undefined;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && dismissible) onClose?.();
      }}
    >
      <DialogContent
        // 弹窗正文由调用方控制，不保证有独立的描述节点；显式声明无描述，避免 Radix 的
        // "Missing Description or aria-describedby={undefined}" 控制台告警。
        aria-describedby={undefined}
        hasCloseButton={dismissible ? true : undefined}
        className={contentClassName}
        data-floating-layer="modal"
        onInteractOutside={onInteractOutside}
        style={{ width, maxWidth: 'calc(100vw - 32px)', zIndex: layer }}
      >
        {bare ? (
          <DialogTitle className="sr-only">{title}</DialogTitle>
        ) : (
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
        )}
        <div className={bare ? 'modal-bare-body' : 'min-h-0 flex-1 overflow-auto px-6 py-4'}>
          {children}
        </div>
        {footer ? <DialogFooter>{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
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
  const width = size === 'narrow' ? 'w-[420px]' : size === 'wide' ? 'w-[720px]' : 'w-[520px]';
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="right"
        showCloseButton
        aria-describedby={undefined}
        className={`${width} max-w-[calc(100vw-16px)]`}
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>
        <SheetBody>{children}</SheetBody>
        {footer ? <SheetFooter>{footer}</SheetFooter> : null}
      </SheetContent>
    </Sheet>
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
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('取消')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={blocked || busy} onClick={onConfirm}>
            {busy ? t('处理中…') : confirmText}
          </Button>
        </>
      }
    >
      <div className="text-[var(--label-2)] text-[13.5px] leading-[1.7]">{body}</div>
      {requireText && (
        <div className="mt-4">
          <label className="lq-label mb-2 block" htmlFor="confirm-text">
            {t('输入「{text}」确认', { text: requireText })}
          </label>
          <input
            id="confirm-text"
            className="lq-field w-full"
            value={typed}
            autoFocus
            onChange={(event) => onTyped?.(event.target.value)}
          />
        </div>
      )}
    </Modal>
  );
}
