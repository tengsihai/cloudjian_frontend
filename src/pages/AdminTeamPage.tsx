import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch } from 'antd';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { HttpError } from '../lib/http';
import type { TeamConfig, Visibility } from '../lib/types';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { errorText, useToast } from '../app/ToastContext';
import { EmptyState } from '../components/EmptyState';

/** 配置对象首次不存在时（GET 404），按存储 Schema §3.9 的默认值展示，保存即由 PUT 创建。 */
const DEFAULT_CONFIG: TeamConfig = {
  default_note_visibility: 'private',
  force_private: false,
  version: 0,
};

export function AdminTeamPage() {
  const queryClient = useQueryClient();
  const { uiLang } = usePreferences();
  const { toast } = useToast();
  const { t } = useI18n();
  const config = useQuery({ queryKey: ['team-config'], queryFn: () => api.getTeamConfig() });
  const [draft, setDraft] = useState<TeamConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const notInitialized = config.isError && config.error instanceof HttpError && config.error.status === 404;

  useEffect(() => {
    if (config.data) setDraft(config.data);
    else if (notInitialized) setDraft((prev) => prev ?? DEFAULT_CONFIG);
  }, [config.data, notInitialized]);

  const baseline = config.data ?? (notInitialized ? DEFAULT_CONFIG : null);

  if (!draft) {
    if (config.isError && !notInitialized) {
      return (
        <div className="admin-page">
          <EmptyState
            title={t('团队设置加载失败')}
            hint={errorText(config.error)}
            action={
              <button type="button" className="btn sm" onClick={() => void config.refetch()}>
                {t('重试')}
              </button>
            }
          />
        </div>
      );
    }
    return (
      <div className="admin-page">
        <div className="skeleton" style={{ width: 180, height: 28 }} />
        <div className="skeleton" style={{ width: '100%', height: 180, marginTop: 22 }} />
      </div>
    );
  }

  const dirty =
    !!baseline &&
    (draft.default_note_visibility !== baseline.default_note_visibility ||
      draft.force_private !== baseline.force_private);

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const next = await api.updateTeamConfig({
        default_note_visibility: draft.default_note_visibility,
        force_private: draft.force_private,
      });
      setDraft(next);
      await queryClient.invalidateQueries({ queryKey: ['team-config'] });
      toast(t('团队设置已保存，生效可能有几分钟延迟'));
    } catch (err) {
      toast(t('保存失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-page" style={{ maxWidth: 800 }}>
      <div className="page-head">
        <div>
          <h1>{t('团队设置')}</h1>
          <p>{t('配置新建笔记的默认可见性与公开限制。')}</p>
        </div>
        <span className="sp" />
        <span className={`save-state ${dirty ? 'dirty' : 'saved'}`}>{dirty ? t('有未保存修改') : t('已保存')}</span>
        <button type="button" className="btn primary" disabled={!dirty || saving} onClick={() => void save()}>
          {saving ? t('保存中…') : t('保存')}
        </button>
      </div>

      <div className="banner" style={{ borderRadius: 'var(--r-sm)', border: 0, marginBottom: 14 }}>
        {t('团队内生效可能有几分钟延迟。已有内容不会被静默迁移。')}
      </div>

      {notInitialized && (
        <div className="banner" style={{ borderRadius: 'var(--r-sm)', border: 0, marginBottom: 14 }}>
          {t('团队配置尚未初始化，保存后会按当前选项创建（版本 v1）。')}
        </div>
      )}

      <div className="card">
        <div className="card-title">{t('新建笔记默认可见性')}</div>
        <p className="caption" style={{ marginBottom: 12 }}>{t('只影响之后新建的笔记，不迁移存量内容。')}</p>
        <div className="row" style={{ gap: 22 }}>
          {(['private', 'public'] as Visibility[]).map((value) => (
            <label key={value} className="row" style={{ gap: 6, cursor: 'pointer' }}>
              <input
                type="radio"
                name="visibility"
                checked={draft.default_note_visibility === value}
                onChange={() => setDraft({ ...draft, default_note_visibility: value })}
              />
              {value === 'private' ? t('私有（仅自己可见）') : t('公开（拿到链接即可访问）')}
            </label>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="row">
          <div>
            <div className="card-title" style={{ marginBottom: 4 }}>{t('禁止公开')}</div>
            <p className="caption">{t('开启后只禁止新的公开操作，不迁移、不删除已经公开的内容。')}</p>
          </div>
          <span className="sp" />
          <Switch
            checked={draft.force_private}
            onChange={(checked) => setDraft({ ...draft, force_private: checked })}
          />
        </div>
        {draft.force_private && (
          <div className="banner" style={{ marginTop: 14, borderRadius: 'var(--r-sm)', border: 0 }}>
            {t('已禁止新的公开操作；已公开的链接仍然有效，需要 owner 手动设为私有。')}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title">{t('当前配置')}</div>
        <dl className="kv">
          <dt>{t('默认可见性')}</dt>
          <dd>{draft.default_note_visibility === 'public' ? t('公开') : t('私有')}</dd>
          <dt>{t('禁止公开')}</dt>
          <dd>{draft.force_private ? t('开启') : t('关闭')}</dd>
          <dt>{t('版本号')}</dt>
          <dd>{notInitialized ? t('未初始化') : `v${draft.version}`}</dd>
          <dt>{t('最近更新')}</dt>
          <dd>{draft.updated_at ? formatDateTime(draft.updated_at, uiLang) : '—'}</dd>
        </dl>
      </div>
    </div>
  );
}
