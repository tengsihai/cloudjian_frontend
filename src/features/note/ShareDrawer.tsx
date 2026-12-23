import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { fetchAllShares } from '../../lib/queries';
import type { Level, ShareCandidate } from '../../lib/types';
import { formatDateTime } from '../../lib/format';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { errorText, useToast } from '../../app/ToastContext';
import { ConfirmDialog, Drawer } from '../../components/Overlays';
import { Button, SelectField } from '../../ui';
import { Input } from 'vitrea-ui/form';

const SEARCH_DEBOUNCE_MS = 250;

export interface ShareTarget {
  type: 'note' | 'dir';
  noteId?: string;
  dir?: string;
  title: string;
}

export function ShareDrawer({
  open,
  target,
  onClose,
}: {
  open: boolean;
  target: ShareTarget | null;
  onClose: () => void;
}) {
  const { uiLang } = usePreferences();
  const { toast } = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [level, setLevel] = useState<Exclude<Level, 'owner'>>('read');
  const [revoking, setRevoking] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setQ('');
      setDebouncedQ('');
      setLevel('read');
      setRevoking(null);
    }
  }, [open]);

  useEffect(() => {
    const keyword = q.trim();
    if (!open || !keyword) {
      setDebouncedQ('');
      return undefined;
    }
    const timer = window.setTimeout(() => setDebouncedQ(keyword), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [open, q]);

  const outgoing = useQuery({
    queryKey: ['shares', 'outgoing', target?.type, target?.noteId ?? target?.dir ?? ''],
    queryFn: ({ signal }) =>
      fetchAllShares(
        {
          scope: 'outgoing',
          target_type: target?.type,
          target_note_id: target?.type === 'note' ? target?.noteId : undefined,
          target_dir: target?.type === 'dir' ? target?.dir : undefined,
        },
        { signal },
      ),
    enabled: open && !!target,
  });

  const candidates = useQuery({
    queryKey: ['share-candidates', debouncedQ],
    queryFn: ({ signal }) => api.getShareCandidates(debouncedQ, { signal }),
    enabled: open && debouncedQ.length > 0,
  });

  const create = useMutation({
    mutationFn: (candidate: ShareCandidate) =>
      api.createShare({
        target_type: target!.type,
        target_note_id: target!.type === 'note' ? target!.noteId : undefined,
        target_dir: target!.type === 'dir' ? target!.dir : undefined,
        grantee: candidate.user_uuid,
        level,
      }),
    onSuccess: () => {
      toast(t('已添加共享成员'));
      setQ('');
      setDebouncedQ('');
      void queryClient.invalidateQueries({ queryKey: ['shares'] });
    },
    onError: (err) => toast(t('共享失败：{msg}', { msg: errorText(err) }), 'error'),
  });

  const revoke = useMutation({
    mutationFn: (shareId: string) => api.revokeShare(shareId),
    onSuccess: () => {
      toast(t('已撤销共享，对方已无法访问'));
      setRevoking(null);
      void queryClient.invalidateQueries({ queryKey: ['shares'] });
    },
    onError: (err) => toast(t('撤销失败：{msg}', { msg: errorText(err) }), 'error'),
  });

  if (!target) return null;

  return (
    <>
      <Drawer
        open={open}
        title={
          target.type === 'dir'
            ? t('共享笔记本 · {title}', { title: target.title })
            : t('共享笔记 · {title}', { title: target.title })
        }
        onClose={onClose}
      >
        <label className="label" htmlFor="share-search">{t('添加成员')}</label>
        <div className="inline-form">
          <Input
            id="share-search"
            className="flex-1"
            placeholder={t('按用户名前缀搜索')}
            value={q}
            onChange={(event) => setQ(event.target.value)}
          />
          <SelectField className="select" value={level} onChange={(event) => setLevel(event.target.value as 'read' | 'edit')}>
            <option value="read">{t('只读')}</option>
            <option value="edit">{t('可编辑')}</option>
          </SelectField>
        </div>

        {q.trim() && (
          <div className="card" style={{ marginTop: 10, padding: 6 }}>
            {(q.trim() !== debouncedQ || candidates.isLoading) && (
              <p className="caption" style={{ padding: 8 }}>{t('搜索中…')}</p>
            )}
            {q.trim() === debouncedQ && candidates.data?.items.length === 0 && (
              <p className="caption" style={{ padding: 8 }}>{t('没有匹配的成员')}</p>
            )}
            {q.trim() === debouncedQ && candidates.data?.items.map((candidate) => (
              <div className="share-row" key={candidate.user_uuid} style={{ padding: '8px 6px' }}>
                <div className="avatar">{candidate.username.slice(0, 1).toUpperCase()}</div>
                <div className="t">
                  <b>{candidate.username}</b>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={create.isPending}
                  onClick={() => create.mutate(candidate)}
                >
                  {t('添加')}
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="section-title">{t('我发出的共享')}</div>
        {outgoing.isLoading && <p className="caption">{t('加载中…')}</p>}
        {outgoing.data?.length === 0 && <p className="caption">{t('还没有共享给任何人')}</p>}
        {outgoing.data?.map((share) => (
          <div className="share-row" key={share.share_id}>
            <div className="avatar">{share.grantee_name.slice(0, 1).toUpperCase()}</div>
            <div className="t">
              <b>{share.grantee_name}</b>
              <span>
                {share.level === 'edit' ? t('可编辑') : t('只读')} · {formatDateTime(share.created_at, uiLang)}
              </span>
            </div>
            <Button type="button" variant="danger" size="sm" onClick={() => setRevoking(share.share_id)}>
              {t('撤销')}
            </Button>
          </div>
        ))}
      </Drawer>

      <ConfirmDialog
        open={!!revoking}
        layer={60}
        title={t('撤销共享')}
        body={t('撤销后对方将立即失去访问权限。对方正在编辑的内容会保留。')}
        confirmText={t('撤销共享')}
        busy={revoke.isPending}
        onClose={() => setRevoking(null)}
        onConfirm={() => revoking && revoke.mutate(revoking)}
      />
    </>
  );
}
