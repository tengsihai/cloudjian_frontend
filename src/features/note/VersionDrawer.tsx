import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { VersionItem } from '../../lib/types';
import { formatBytes, formatDateTime } from '../../lib/format';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { errorText, useToast } from '../../app/ToastContext';
import { ConfirmDialog, Drawer } from '../../components/Overlays';
import { Button } from '../../ui';

export function VersionDrawer({
  open,
  noteId,
  canEdit,
  isOwner,
  currentContent,
  beforeRollback,
  onRestored,
  onClose,
}: {
  open: boolean;
  noteId: string;
  canEdit: boolean;
  isOwner: boolean;
  currentContent: string;
  /** 回滚前先保存编辑器里尚未保存的内容；返回 false 时中止回滚。 */
  beforeRollback?: () => Promise<boolean>;
  onRestored: (content: string, etag: string) => void;
  onClose: () => void;
}) {
  const { uiLang } = usePreferences();
  const { toast } = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [compareTs, setCompareTs] = useState<number | null>(null);
  const [rollbackTs, setRollbackTs] = useState<number | null>(null);
  const [deleteTs, setDeleteTs] = useState<number | null>(null);

  useEffect(() => {
    if (!open) {
      setCompareTs(null);
      setRollbackTs(null);
      setDeleteTs(null);
    }
  }, [open]);

  const versions = useQuery({
    queryKey: ['versions', noteId],
    queryFn: ({ signal }) => api.getVersions(noteId, { signal }),
    enabled: open,
  });

  const detail = useQuery({
    queryKey: ['version', noteId, compareTs],
    queryFn: ({ signal }) => api.getVersion(noteId, compareTs!, { signal }),
    enabled: open && compareTs !== null,
  });

  const rollback = useMutation({
    mutationFn: async (target: { ts: number; content: string }) => {
      // 回滚接口只会把服务端当前内容快照成版本；编辑器里未保存的脏内容必须先落库，
      // 否则回滚会连同本地草稿一起被覆盖丢失。
      if (beforeRollback && !(await beforeRollback())) return null;
      const result = await api.rollbackVersion(noteId, target.ts);
      return { ...result, content: target.content };
    },
    onSuccess: async (result) => {
      if (!result) {
        // 前置保存失败或触发冲突：收起确认框，由编辑器展示保存失败 / 冲突面板。
        setRollbackTs(null);
        return;
      }
      toast(t('已回滚到所选版本，当前内容已先保存为新版本'));
      setRollbackTs(null);
      setCompareTs(null);
      onRestored(result.content, result.etag);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['versions', noteId] }),
        // 回滚后服务端正文与 ETag 已变，同步详情缓存，避免离开再回来沿用旧 ETag
        queryClient.invalidateQueries({ queryKey: ['note', noteId] }),
        // 回滚会改正文里的双链，图谱 / 入链需重新拉取
        queryClient.invalidateQueries({ queryKey: ['graph'] }),
      ]);
    },
    onError: (err) => toast(t('回滚失败：{msg}', { msg: errorText(err) }), 'error'),
  });

  const remove = useMutation({
    mutationFn: (ts: number) => api.deleteVersion(noteId, ts),
    onSuccess: async () => {
      toast(t('版本已删除'));
      setDeleteTs(null);
      await queryClient.invalidateQueries({ queryKey: ['versions', noteId] });
    },
    onError: (err) => toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error'),
  });

  const items = versions.data?.items ?? [];
  const current = items.find((item) => item.ts === compareTs) ?? null;

  return (
    <>
      <Drawer
        open={open}
        size="wide"
        title={compareTs ? t('版本对比') : t('版本历史')}
        onClose={onClose}
        footer={
          compareTs && current ? (
            <>
              <Button type="button" variant="secondary" onClick={() => setCompareTs(null)}>
                {t('返回列表')}
              </Button>
              <span className="sp" />
              {isOwner && (
                <Button type="button" variant="danger" onClick={() => setDeleteTs(current.ts)}>
                  {t('删除此版本')}
                </Button>
              )}
              {canEdit && (
                <Button
                  type="button"
                  variant="primary"
                  disabled={!detail.data || detail.data.ts !== current.ts}
                  onClick={() => setRollbackTs(current.ts)}
                >
                  {t('回滚到此版本')}
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        {!compareTs && (
          <>
            <p className="caption" style={{ marginBottom: 10 }}>
              {t('历史版本单篇最多保留 50 条。')}
            </p>
            {versions.isLoading && <p className="caption">{t('加载中…')}</p>}
            {items.map((item) => (
              <VersionRow
                key={item.ts}
                item={item}
                lang={uiLang}
                onCompare={() => setCompareTs(item.ts)}
                isOwner={isOwner}
                onDelete={() => setDeleteTs(item.ts)}
              />
            ))}
            {!versions.isLoading && items.length === 0 && <p className="caption">{t('还没有历史版本')}</p>}
          </>
        )}

        {compareTs && (
          <>
            <div className="row" style={{ marginBottom: 10 }}>
              <div>
                <div className="caption">{t('选中版本')}</div>
                <b>{formatDateTime(current?.ts, uiLang)}</b>
              </div>
              <span className="sp" />
              <div style={{ textAlign: 'right' }}>
                <div className="caption">{t('当前内容')}</div>
                <b>{t('正在编辑的版本')}</b>
              </div>
            </div>
            {detail.isLoading && <p className="caption">{t('加载版本内容…')}</p>}
            {detail.data && (
              <div className="split-view">
                <div>
                  <div className="caption" style={{ marginBottom: 6 }}>{t('历史版本')}</div>
                  <DiffPre base={detail.data.content} other={currentContent} side="base" />
                </div>
                <div>
                  <div className="caption" style={{ marginBottom: 6 }}>{t('当前内容')}</div>
                  <DiffPre base={detail.data.content} other={currentContent} side="other" />
                </div>
              </div>
            )}
          </>
        )}
      </Drawer>

      <ConfirmDialog
        open={rollbackTs !== null}
        layer={60}
        title={t('回滚版本')}
        body={t('回滚前会先保存当前修改为新版本。回滚后这篇笔记的版本号会继续增加。')}
        confirmText={t('回滚')}
        busy={rollback.isPending}
        onClose={() => setRollbackTs(null)}
        onConfirm={() => {
          if (rollbackTs === null || !detail.data || detail.data.ts !== rollbackTs) return;
          rollback.mutate({ ts: rollbackTs, content: detail.data.content });
        }}
      />
      <ConfirmDialog
        open={deleteTs !== null}
        layer={60}
        title={t('删除版本')}
        body={t('删除后这个历史版本无法恢复，当前正文不受影响。')}
        confirmText={t('删除版本')}
        busy={remove.isPending}
        onClose={() => setDeleteTs(null)}
        onConfirm={() => deleteTs !== null && remove.mutate(deleteTs)}
      />
    </>
  );
}

function VersionRow({
  item,
  lang,
  isOwner,
  onCompare,
  onDelete,
}: {
  item: VersionItem;
  lang: 'zh-CN' | 'en' | 'ja';
  isOwner: boolean;
  onCompare: () => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="share-row">
      <div className="t">
        <b>{formatDateTime(item.ts, lang)}</b>
        <span>
          {item.version ? `v${item.version} · ` : ''}{formatBytes(item.size)}{item.author ? ` · ${item.author}` : ''}
        </span>
      </div>
      <Button type="button" variant="secondary" size="sm" onClick={onCompare}>
        {t('并排对比')}
      </Button>
      {isOwner && (
        <Button type="button" variant="danger" size="sm" onClick={onDelete}>
          {t('删除')}
        </Button>
      )}
    </div>
  );
}

function DiffPre({ base, other, side }: { base: string; other: string; side: 'base' | 'other' }) {
  const lines = useMemo(() => {
    const baseSet = new Set(base.split('\n'));
    const otherSet = new Set(other.split('\n'));
    return (side === 'base' ? base : other).split('\n').map((line) => ({
      line,
      changed: side === 'base' ? !otherSet.has(line) : !baseSet.has(line),
    }));
  }, [base, other, side]);

  return (
    <pre>
      {lines.map((entry, index) => (
        <span
          key={`${index}-${entry.line.slice(0, 8)}`}
          style={
            entry.changed
              ? {
                  display: 'block',
                  background: side === 'base' ? 'var(--danger-soft)' : 'var(--success-soft)',
                }
              : { display: 'block' }
          }
        >
          {entry.line || ' '}
        </span>
      ))}
    </pre>
  );
}
