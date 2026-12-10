import { useEffect, useState } from 'react';
import type { NoteDetail } from '../../lib/types';
import { ConfirmDialog } from '../../components/Overlays';
import { Button } from '../../ui';
import { useI18n } from '../../app/useI18n';

export function ConflictPanel({
  open,
  server,
  mine,
  busy,
  onApply,
  onOverwrite,
  onDiscard,
}: {
  open: boolean;
  server: (NoteDetail & { etag: string }) | null;
  mine: { title: string; content: string };
  busy: boolean;
  onApply: (content: string) => void;
  onOverwrite: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const [merged, setMerged] = useState(mine.content);
  const [confirm, setConfirm] = useState<'overwrite' | 'discard' | null>(null);

  useEffect(() => {
    if (open) {
      setMerged(mine.content);
      setConfirm(null);
    }
  }, [open, mine.content]);

  if (!open || !server) return null;

  return (
    <>
      <div className="conflict" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{t('这篇笔记已在其他窗口更新，请选择保留方式')}</h2>
          <span className="sp" />
          <span className="caption">{t('服务端 v{version}', { version: server.version })}</span>
        </div>
        <div className="conflict-body">
          <section className="conflict-col">
            <header>{t('服务端版本')}</header>
            <pre>{server.content || t('（空）')}</pre>
          </section>
          <section className="conflict-col">
            <header>{t('我的版本')}</header>
            <pre>{mine.content || t('（空）')}</pre>
          </section>
          <section className="conflict-col">
            <header>{t('合并结果（可编辑）')}</header>
            <textarea value={merged} onChange={(event) => setMerged(event.target.value)} spellCheck={false} />
          </section>
        </div>
        <div className="conflict-foot">
          <span className="caption">{t('默认以「我的版本」为底，请确认最终内容后再保存。')}</span>
          <span className="sp" />
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirm('discard')}>
            {t('放弃我的修改')}
          </Button>
          <Button type="button" variant="danger" disabled={busy} onClick={() => setConfirm('overwrite')}>
            {t('覆盖服务端')}
          </Button>
          <Button type="button" variant="primary" disabled={busy} onClick={() => onApply(merged)}>
            {busy ? t('保存中…') : t('应用合并结果')}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirm === 'overwrite'}
        layer={60}
        title={t('覆盖服务端')}
        body={t('服务端上其他窗口保存的内容会被你的版本覆盖，且不会保留为版本历史。确定继续吗？')}
        confirmText={t('覆盖服务端')}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={onOverwrite}
      />
      <ConfirmDialog
        open={confirm === 'discard'}
        layer={60}
        title={t('放弃我的修改')}
        body={t('当前未保存的修改会被丢弃，编辑器将载入服务端最新内容。此操作无法撤销。')}
        confirmText={t('放弃我的修改')}
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={onDiscard}
      />
    </>
  );
}
