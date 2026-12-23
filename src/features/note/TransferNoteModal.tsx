import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { NoteSummary } from '../../lib/types';
import { useI18n } from '../../app/useI18n';
import { errorText, useToast } from '../../app/ToastContext';
import { Modal } from '../../components/Overlays';
import { Button, SelectField } from '../../ui';

/** 递归拉取当前用户的全部笔记本路径（mock/真实接口都只按层返回目录）。 */
async function collectNotebooks(path = '', depth = 0): Promise<string[]> {
  if (depth > 8) return [];
  const { items } = await api.getDirs({ scope: 'mine', path, depth: 1 });
  const children = items.filter((item) => item.type === 'dir').map((item) => item.path);
  // 逐个子笔记本递归，避免宽目录树同时发起大量请求。
  const nested: string[] = [];
  for (const child of children) {
    nested.push(...(await collectNotebooks(child, depth + 1)));
  }
  return [...children, ...nested];
}

export function TransferNoteModal({
  open,
  mode,
  note,
  onClose,
  onDone,
}: {
  open: boolean;
  mode: 'move' | 'copy';
  note: Pick<NoteSummary, 'note_id' | 'title' | 'category_path'> | null;
  onClose: () => void;
  onDone?: (note: NoteSummary) => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [notebooks, setNotebooks] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !note) return undefined;
    let disposed = false;
    setLoading(true);
    setTarget(mode === 'move' ? note.category_path ?? '' : '');
    collectNotebooks()
      .then((paths) => {
        if (!disposed) setNotebooks(paths);
      })
      .catch(() => {
        if (!disposed) setNotebooks([]);
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [open, note, mode]);

  if (!note) return null;

  const sameDir = mode === 'move' && target === (note.category_path ?? '');
  const disabled = busy || loading || sameDir;

  async function submit() {
    if (!note || disabled) return;
    setBusy(true);
    try {
      const result =
        mode === 'move'
          ? await api.moveNote({ note_id: note.note_id, category_path: target })
          : await api.copyNote({ note_id: note.note_id, category_path: target });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notes'] }),
        queryClient.invalidateQueries({ queryKey: ['dirs'] }),
        queryClient.invalidateQueries({ queryKey: ['note'] }),
        queryClient.invalidateQueries({ queryKey: ['graph'] }),
      ]);
      toast(
        mode === 'move'
          ? t('已将「{title}」移动到「{dir}」', { title: note.title || t('未命名笔记'), dir: target || t('根目录') })
          : t('已复制「{title}」到「{dir}」', { title: note.title || t('未命名笔记'), dir: target || t('根目录') }),
      );
      onDone?.(result);
      onClose();
    } catch (err) {
      toast(t('操作失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      title={mode === 'move' ? t('移动到其他笔记本') : t('复制到其他笔记本')}
      width={480}
      onClose={busy ? undefined : onClose}
      dismissible={!busy}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {t('取消')}
          </Button>
          <Button type="button" variant="primary" disabled={disabled} onClick={() => void submit()}>
            {busy ? t('处理中…') : mode === 'move' ? t('移动') : t('复制')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <span className="label">{t('标题')}</span>
          <div className="transfer-note">
            <b>{note.title || t('未命名笔记')}</b>
            <span className="caption">
              {t('当前位于')} {note.category_path || t('根目录')}
            </span>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="transfer-target">{t('目标笔记本')}</label>
          <SelectField
            id="transfer-target"
            className="lq-field"
            value={target}
            disabled={loading}
            onChange={(event) => setTarget(event.target.value)}
          >
            <option value="">{t('根目录')}</option>
            {notebooks.map((path) => (
              <option key={path} value={path}>{path}</option>
            ))}
          </SelectField>
          <p className="caption" style={{ marginTop: 5 }}>
            {sameDir
              ? t('已在该笔记本')
              : mode === 'move'
                ? t('移动后原位置的这篇笔记会被移走，分享链接保持不变。')
                : t('复制会生成一篇独立的新笔记，之后两者互不影响。')}
          </p>
        </div>
      </div>
    </Modal>
  );
}
