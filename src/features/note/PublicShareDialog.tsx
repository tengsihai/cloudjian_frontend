import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { ShareDuration, ShareLink } from '../../lib/types';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { errorText, useToast } from '../../app/ToastContext';
import { ConfirmDialog, Drawer } from '../../components/Overlays';
import { Button } from '../../ui';
import { Input } from 'vitrea-ui/form';

const DURATIONS: Array<{ value: ShareDuration; label: string }> = [
  { value: '24h', label: '24 小时' },
  { value: '7d', label: '7 天' },
  { value: '30d', label: '30 天' },
  { value: 'never', label: '永不过期' },
];

function durationOf(shareLink: ShareLink | null): ShareDuration {
  if (!shareLink) return '7d';
  if (shareLink.expires_at == null) return 'never';
  const remaining = shareLink.expires_at - Date.now();
  if (remaining > 15 * 24 * 60 * 60 * 1000) return '30d';
  if (remaining > 3 * 24 * 60 * 60 * 1000) return '7d';
  return '24h';
}

export function PublicShareDialog({
  open,
  noteId,
  title,
  shareLink,
  onClose,
  onChanged,
}: {
  open: boolean;
  noteId: string;
  title: string;
  shareLink: ShareLink | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { uiLang } = usePreferences();
  const { toast } = useToast();
  const { t } = useI18n();
  const [duration, setDuration] = useState<ShareDuration>('7d');
  const [token, setToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    if (!open) return;
    // 只在打开弹窗时初始化；保存后父级刷新 shareLink 不能把用户刚选的时长改回默认值。
    setDuration(durationOf(shareLink));
    setToken(shareLink?.token ?? null);
    setExpiresAt(shareLink?.expires_at ?? null);
    setBusy(false);
    setRevoking(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const link = token ? `${window.location.origin}/p/${token}` : '';

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast(t('链接已复制'));
    } catch {
      toast(t('复制失败，请手动选择链接'), 'error');
    }
  }

  async function save() {
    setBusy(true);
    try {
      const result = await api.setShareLink(noteId, duration);
      setToken(result.token);
      setExpiresAt(result.expires_at);
      toast(shareLink ? t('分享有效期已更新') : t('分享链接已生成'));
      onChanged();
    } catch (err) {
      toast(t('操作失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      await api.revokeShareLink(noteId);
      setToken(null);
      setExpiresAt(null);
      setRevoking(false);
      toast(t('已停止分享，原链接立即失效'));
      onChanged();
    } catch (err) {
      toast(t('操作失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Drawer open={open} title={t('分享链接 · {title}', { title })} onClose={onClose}>
        {link ? (
          <div className="card" style={{ padding: 12, marginBottom: 16 }}>
            <div className="row" style={{ gap: 8 }}>
              <Input className="flex-1" readOnly value={link} onFocus={(event) => event.target.select()} />
              <Button type="button" variant="secondary" size="sm" onClick={() => void copyLink()}>
                {t('复制链接')}
              </Button>
            </div>
            <p className="caption" style={{ marginTop: 8 }}>
              {expiresAt == null
                ? t('有效期：永不过期')
                : t('有效期至 {time}', { time: formatDateTime(expiresAt, uiLang) })}
            </p>
          </div>
        ) : (
          <p className="caption" style={{ marginBottom: 16 }}>{t('尚未生成分享链接')}</p>
        )}

        <div className="section-title">{t('有效期')}</div>
        <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
          {DURATIONS.map((option) => (
            <label key={option.value} className="row" style={{ gap: 6, cursor: 'pointer' }}>
              <input
                type="radio"
                name="share-duration"
                checked={duration === option.value}
                onChange={() => setDuration(option.value)}
              />
              {t(option.label)}
            </label>
          ))}
        </div>

        <div className="row" style={{ gap: 8, marginTop: 18 }}>
          <Button type="button" variant="primary" disabled={busy} onClick={() => void save()}>
            {busy ? t('处理中…') : link ? t('更新有效期') : t('生成链接')}
          </Button>
          {link && (
            <Button type="button" variant="danger" disabled={busy} onClick={() => setRevoking(true)}>
              {t('停止分享')}
            </Button>
          )}
        </div>
      </Drawer>

      <ConfirmDialog
        open={revoking}
        layer={60}
        title={t('停止分享')}
        body={t('停止后链接立即失效，已经打开页面的人刷新后将无法继续查看。')}
        confirmText={t('停止分享')}
        busy={busy}
        onClose={() => setRevoking(false)}
        onConfirm={() => void revoke()}
      />
    </>
  );
}
