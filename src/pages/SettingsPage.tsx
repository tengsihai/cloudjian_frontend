import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Table, Tooltip } from 'antd';
import type { TableColumnsType } from 'antd';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { AccessLogItem, EditorMode, ListSort, Profile, Theme, UiLang } from '../lib/types';
import { useAuth } from '../app/AuthContext';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { errorText, useToast } from '../app/ToastContext';
import { fileToAvatar } from '../lib/avatar';

type Tab = 'general' | 'editor' | 'security';

const LANG_OPTIONS: Array<{ value: UiLang; label: string }> = [
  { value: 'zh-CN', label: '中文' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
];

const TZ_OPTIONS = ['Asia/Shanghai', 'Asia/Tokyo', 'UTC', 'Europe/London', 'America/New_York'];

/** 只比可编辑字段：接口响应还带 version / updated_at，整对象比较会把保存后的版本号算成「脏」。 */
function sameProfile(a: Profile, b: Profile) {
  return (
    a.ui_lang === b.ui_lang &&
    (a.nickname ?? null) === (b.nickname ?? null) &&
    a.tz === b.tz &&
    a.theme === b.theme &&
    a.editor_mode === b.editor_mode &&
    a.list_sort === b.list_sort &&
    a.page_size === b.page_size &&
    (a.avatar ?? null) === (b.avatar ?? null)
  );
}

export function SettingsPage() {
  const navigate = useNavigate();
  const { profile, loaded, saveProfile, applyTheme, applyLanguage } = usePreferences();
  const { signOut, session } = useAuth();
  const { toast } = useToast();
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('general');
  const [draft, setDraft] = useState<Profile>(profile);
  const [saving, setSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const dirtyRef = useRef(false);
  const savedThemeRef = useRef<Theme>(profile.theme);
  const savedLangRef = useRef(profile.ui_lang);

  useEffect(() => {
    if (loaded) setDraft(profile);
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    savedThemeRef.current = profile.theme;
  }, [profile.theme]);

  useEffect(() => {
    savedLangRef.current = profile.ui_lang;
  }, [profile.ui_lang]);

  const dirty = !sameProfile(draft, profile);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(
    () => () => {
      if (dirtyRef.current) {
        applyTheme(savedThemeRef.current);
        applyLanguage(savedLangRef.current);
      }
    },
    [applyTheme, applyLanguage],
  );

  async function pickAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const avatar = await fileToAvatar(file);
      setDraft((prev) => ({ ...prev, avatar }));
    } catch (err) {
      toast(errorText(err), 'error');
    }
  }

  async function save() {
    setSaving(true);
    try {
      const next = await saveProfile(draft);
      // 保存后以服务端返回为准（含 version），否则 draft 还停在旧对象上
      setDraft(next);
      toast(t('设置已保存'));
    } catch (err) {
      toast(t('保存失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="settings-page">
      <div className="page-head" style={{ alignItems: 'center' }}>
        <div>
          <h1>{t('个人设置')}</h1>
          <p>{t('偏好会同步到你的所有设备。')}</p>
        </div>
        <span className="sp" />
        <span className={`save-state ${dirty ? 'dirty' : 'saved'}`}>
          {saving ? t('保存中…') : dirty ? t('有未保存修改') : t('已保存')}
        </span>
        <button type="button" className="btn primary" disabled={!dirty || saving} onClick={() => void save()}>
          {t('保存设置')}
        </button>
      </div>

      <div className="settings-layout">
        <nav className="settings-nav">
          <button type="button" className={tab === 'general' ? 'on' : ''} onClick={() => setTab('general')}>
            {t('通用')}
          </button>
          <button type="button" className={tab === 'editor' ? 'on' : ''} onClick={() => setTab('editor')}>
            {t('编辑器')}
          </button>
          <button type="button" className={tab === 'security' ? 'on' : ''} onClick={() => setTab('security')}>
            {t('安全设置')}
          </button>
        </nav>

        <div>
          {tab === 'general' && (
            <>
              <div className="card">
                <div className="card-title">{t('头像')}</div>
                <div className="row" style={{ gap: 16, alignItems: 'center' }}>
                  <span className="avatar avatar-lg">
                    {draft.avatar ? (
                      <img src={draft.avatar} alt={t('头像')} />
                    ) : (
                      session?.user.username.slice(0, 1).toUpperCase()
                    )}
                  </span>
                  <div className="col" style={{ gap: 8, alignItems: 'flex-start' }}>
                    <div className="row" style={{ gap: 8 }}>
                      <button type="button" className="btn sm" onClick={() => avatarInputRef.current?.click()}>
                        {t('上传头像')}
                      </button>
                      {draft.avatar && (
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => setDraft({ ...draft, avatar: null })}
                        >
                          {t('移除')}
                        </button>
                      )}
                    </div>
                    <p className="caption">{t('支持 PNG / JPG / WebP，自动裁剪为 128×128；保存设置后生效。')}</p>
                  </div>
                </div>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  onChange={(event) => void pickAvatar(event)}
                />
              </div>
              <div className="card">
                <div className="card-title">{t('昵称')}</div>
                <div>
                  <input
                    className="field"
                    value={draft.nickname ?? ''}
                    maxLength={24}
                    placeholder={t('例如：小王')}
                    onChange={(event) => setDraft({ ...draft, nickname: event.target.value })}
                  />
                  <p className="caption" style={{ marginTop: 5 }}>
                    {t('昵称只用于界面展示，不影响登录用户名。')}
                  </p>
                </div>
              </div>
              <div className="card">
                <div className="card-title">{t('界面')}</div>
                <div style={{ display: 'grid', gap: 18 }}>
                  <div>
                    <span className="label">{t('界面语言')}</span>
                    <select
                      className="field"
                      value={draft.ui_lang}
                      onChange={(event) => {
                        const lang = event.target.value as UiLang;
                        setDraft({ ...draft, ui_lang: lang });
                        applyLanguage(lang);
                      }}
                    >
                      {LANG_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                    <p className="caption" style={{ marginTop: 5 }}>{t('保存后生效，日期与数字按所选语言格式化。')}</p>
                  </div>
                  <div>
                    <span className="label">{t('时区')}</span>
                    <select
                      className="field"
                      value={draft.tz}
                      onChange={(event) => setDraft({ ...draft, tz: event.target.value })}
                    >
                      {TZ_OPTIONS.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <span className="label">{t('主题')}</span>
                    <div className="row" style={{ gap: 20 }}>
                      {(['light', 'dark'] as Theme[]).map((value) => (
                        <label key={value} className="row" style={{ gap: 6, cursor: 'pointer' }}>
                          <input
                            type="radio"
                            name="theme"
                            checked={draft.theme === value}
                            onChange={() => {
                              setDraft({ ...draft, theme: value });
                              applyTheme(value);
                            }}
                          />
                          {value === 'light' ? t('浅色（默认）') : t('暗色')}
                        </label>
                      ))}
                    </div>
                    <p className="caption" style={{ marginTop: 5 }}>{t('切换立即预览，保存后同步到其他设备。')}</p>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'editor' && (
            <div className="card">
              <div className="card-title">{t('编辑器与列表')}</div>
              <div style={{ display: 'grid', gap: 18 }}>
                <div>
                  <span className="label">{t('默认编辑模式')}</span>
                  <select
                    className="field"
                    value={draft.editor_mode}
                    onChange={(event) => setDraft({ ...draft, editor_mode: event.target.value as EditorMode })}
                  >
                    <option value="wysiwyg">{t('所见即所得')}</option>
                    <option value="ir">{t('即时渲染')}</option>
                    <option value="sv">{t('分屏预览')}</option>
                  </select>
                </div>
                <div>
                  <span className="label">{t('列表默认排序')}</span>
                  <select
                    className="field"
                    value={draft.list_sort}
                    onChange={(event) => setDraft({ ...draft, list_sort: event.target.value as ListSort })}
                  >
                    <option value="updated">{t('更新时间')}</option>
                    <option value="created">{t('创建时间')}</option>
                    <option value="title">{t('标题')}</option>
                  </select>
                  <p className="caption" style={{ marginTop: 5 }}>
                    {t('标题排序由服务端使用 Intl.Collator 定序，前端不二次排序。')}
                  </p>
                </div>
                <div>
                  <span className="label">{t('每页条数')}</span>
                  <select
                    className="field"
                    value={draft.page_size}
                    onChange={(event) =>
                      setDraft({ ...draft, page_size: Number(event.target.value) as 20 | 50 | 100 })
                    }
                  >
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <SecuritySettings
              onPasswordDone={async () => {
                toast(t('密码已修改，请重新登录'));
                signOut();
                navigate('/login', { replace: true });
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

type SecurityTab = 'password' | 'access';

/** 安全设置：修改密码 + 笔记访问记录两个子页。 */
function SecuritySettings({ onPasswordDone }: { onPasswordDone: () => Promise<void> | void }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SecurityTab>('password');
  return (
    <>
      <div className="home-tabs security-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'password'}
          className={tab === 'password' ? 'on' : ''}
          onClick={() => setTab('password')}
        >
          {t('修改密码')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'access'}
          className={tab === 'access' ? 'on' : ''}
          onClick={() => setTab('access')}
        >
          {t('笔记访问记录')}
        </button>
      </div>
      {tab === 'password' ? <PasswordForm onDone={onPasswordDone} /> : <AccessLogPanel />}
    </>
  );
}

function AccessLogPanel() {
  const { t } = useI18n();
  const { uiLang } = usePreferences();
  const logs = useQuery({ queryKey: ['access-logs'], queryFn: () => api.getAccessLogs() });
  const current = logs.data?.current;

  const columns: TableColumnsType<AccessLogItem> = [
    { title: t('应用'), dataIndex: 'app', width: 160 },
    {
      title: t('访问日期'),
      dataIndex: 'accessed_at',
      width: 200,
      render: (value: number) => (
        <span className="caption">{formatDateTime(value, uiLang)}</span>
      ),
    },
    {
      title: t('IP地址'),
      dataIndex: 'ip',
      width: 180,
      render: (value: string) => (
        <span style={{ fontFamily: 'var(--mono)' }}>{value}</span>
      ),
    },
    {
      title: (
        <span className="th-with-help">
          {t('访问地点')}
          <Tooltip
            title={t('访问地点是基于反向IP地理位置查询进行的，无法保证百分之百精确。')}
          >
            <QuestionCircleOutlined aria-label={t('关于访问地点的说明')} />
          </Tooltip>
        </span>
      ),
      dataIndex: 'location',
    },
  ];

  return (
    <div className="card">
      <div className="card-title">{t('笔记访问记录')}</div>
      <p className="access-hint">
        {logs.isLoading
          ? t('正在读取访问记录…')
          : t('目前，你正在从来自{region}的IP地址{ip}访问云笺笔记。', {
              region: current?.location ?? t('未知地区'),
              ip: current?.ip ?? '—',
            })}
      </p>
      {logs.isError ? (
        <p className="caption" style={{ color: 'var(--danger)' }}>{errorText(logs.error)}</p>
      ) : (
        <Table
          rowKey="log_id"
          columns={columns}
          dataSource={logs.data?.items ?? []}
          loading={logs.isLoading}
          pagination={false}
          size="middle"
          locale={{ emptyText: t('暂无访问记录') }}
        />
      )}
      <p className="caption" style={{ marginTop: 12 }}>
        {t('访问地点由 IP 反查得到，仅供安全参考。')}
      </p>
    </div>
  );
}

function PasswordForm({ onDone }: { onDone: () => Promise<void> | void }) {
  const { toast } = useToast();
  const { t } = useI18n();
  const [previous, setPrevious] = useState('');
  const [proposed, setProposed] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const rules = {
    length: proposed.length >= 8 && proposed.length <= 20,
    upper: /[A-Z]/.test(proposed),
    lower: /[a-z]/.test(proposed),
    digit: /\d/.test(proposed),
  };
  const valid = rules.length && rules.upper && rules.lower && rules.digit && proposed === confirm && !!previous;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      await api.changePassword(previous, proposed);
      await onDone();
    } catch (err) {
      toast(t('修改失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <div className="card-title">{t('修改密码')}</div>
      <p className="caption" style={{ marginBottom: 16 }}>
        {t('修改成功后所有设备会退出登录，旧凭证最长 60 秒内失效。')}
      </p>
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <label className="label" htmlFor="prev-password">{t('当前密码')}</label>
          <input
            id="prev-password"
            className="field"
            type="password"
            autoComplete="current-password"
            value={previous}
            onChange={(event) => setPrevious(event.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="new-password">{t('新密码')}</label>
          <input
            id="new-password"
            className="field"
            type="password"
            autoComplete="new-password"
            value={proposed}
            onChange={(event) => setProposed(event.target.value)}
          />
          <ul style={{ listStyle: 'none', marginTop: 8, display: 'grid', gap: 4 }}>
            <Rule ok={rules.length}>{t('8–20 位')}</Rule>
            <Rule ok={rules.upper}>{t('包含大写字母')}</Rule>
            <Rule ok={rules.lower}>{t('包含小写字母')}</Rule>
            <Rule ok={rules.digit}>{t('包含数字')}</Rule>
          </ul>
        </div>
        <div>
          <label className="label" htmlFor="confirm-password">{t('确认新密码')}</label>
          <input
            id="confirm-password"
            className="field"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
          {confirm && confirm !== proposed && (
            <p className="caption" style={{ color: 'var(--danger)', marginTop: 5 }}>{t('两次输入的密码不一致')}</p>
          )}
        </div>
        <div>
          <button type="submit" className="btn primary" disabled={!valid || busy}>
            {busy ? t('修改中…') : t('修改密码')}
          </button>
        </div>
      </div>
    </form>
  );
}

function Rule({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="caption" style={{ color: ok ? 'var(--success-ink)' : 'var(--ink-3)' }}>
      {ok ? '✓' : '○'} {children}
    </li>
  );
}
