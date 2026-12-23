import { useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, SelectField, Table, Tooltip } from '../ui';
import { Input } from 'vitrea-ui/form';
import type { TableColumnsType } from '../ui';
import { Check, Circle, Settings, LockKeyhole, CircleHelp, Type } from 'lucide-react';
import { api } from '../lib/api';
import { ApiError } from '../lib/errors';
import { formatDateTime } from '../lib/format';
import type { AccessLogItem, EditorMode, ListSort, Profile, Theme, UiLang } from '../lib/types';
import { useAuth } from '../app/AuthContext';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { errorText, useToast } from '../app/ToastContext';
import { fileToAvatar } from '../lib/avatar';
import { getSession } from '../lib/auth';
import { ConfirmDialog } from '../components/Overlays';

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
  const { profile, loaded, saveProfile, refreshProfile, applyTheme, applyLanguage } = usePreferences();
  const { signOut, session } = useAuth();
  const { toast } = useToast();
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('general');
  const [draft, setDraft] = useState<Profile>(profile);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const dirtyRef = useRef(false);
  const bypassBlockRef = useRef(false);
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

  // 站内路由切换（侧栏链接、浏览器前进/后退、代码 navigate）统一拦截；
  // 关闭/刷新标签页仍由下面的 beforeunload 处理。
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    // 已退出登录（主动登出 / 401 / 改密）时不再拦截，否则会被卡在设置页。
    // 直接读本地会话而不是组件里的 session：登出时 RequireAuth 的跳转可能先于本组件重渲染。
    if (bypassBlockRef.current || !dirty || !getSession()) return false;
    return (
      currentLocation.pathname !== nextLocation.pathname ||
      currentLocation.search !== nextLocation.search
    );
  });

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
    setConflict(null);
    try {
      const next = await saveProfile(draft);
      // 保存后以服务端返回为准（含 version），否则 draft 还停在旧对象上
      setDraft(next);
      toast(t('设置已保存'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 412) {
        // 偏好被其他设备或窗口修改：提示刷新，重新拉取服务端最新设置后再编辑。
        const message = errorText(err) || t('设置已被修改，请刷新');
        setConflict(message);
        toast(message, 'error');
      } else {
        toast(t('保存失败：{msg}', { msg: errorText(err) }), 'error');
      }
    } finally {
      setSaving(false);
    }
  }

  async function refreshAfterConflict() {
    setRefreshing(true);
    try {
      const fresh = await refreshProfile();
      setDraft(fresh);
      applyTheme(fresh.theme);
      applyLanguage(fresh.ui_lang);
      setConflict(null);
      toast(t('已加载最新设置'));
    } catch (err) {
      toast(t('刷新失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setRefreshing(false);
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
        <Button type="button" variant="primary" disabled={!dirty || saving || !!conflict} onClick={() => void save()}>
          {t('保存设置')}
        </Button>
      </div>

      {conflict && (
        <div className="banner error" style={{ margin: '0 0 12px', borderRadius: 'var(--r-sm)', border: 0 }}>
          <span>{conflict}</span>
          <span className="sp" />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={refreshing}
            onClick={() => void refreshAfterConflict()}
          >
            {refreshing ? t('加载中…') : t('刷新')}
          </Button>
        </div>
      )}

      <div className="settings-layout">
        <nav className="settings-nav">
          <button type="button" className={tab === 'general' ? 'on' : ''} onClick={() => setTab('general')}>
            <Settings size={16} />
            <span>{t('通用')}</span>
          </button>
          <button type="button" className={tab === 'editor' ? 'on' : ''} onClick={() => setTab('editor')}>
            <Type size={16} />
            <span>{t('编辑器')}</span>
          </button>
          <button type="button" className={tab === 'security' ? 'on' : ''} onClick={() => setTab('security')}>
            <LockKeyhole size={16} />
            <span>{t('安全设置')}</span>
          </button>
        </nav>

        <div className="settings-pane">
          {tab === 'general' && (
            <>
              <section className="settings-group">
                <h2>{t('账户')}</h2>
                <div className="settings-card">
                  <SettingRow label={t('头像')}>
                    <span className="avatar avatar-lg">
                      {draft.avatar ? (
                        <img src={draft.avatar} alt={t('头像')} />
                      ) : (
                        session?.user.username.slice(0, 1).toUpperCase()
                      )}
                    </span>
                    <Button type="button" variant="secondary" size="sm" onClick={() => avatarInputRef.current?.click()}>
                      {t('上传头像')}
                    </Button>
                    {draft.avatar && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setDraft({ ...draft, avatar: null })}
                      >
                        {t('移除')}
                      </Button>
                    )}
                  </SettingRow>
                  <SettingRow label={t('昵称')}>
                    <Input
                      className="setting-input w-full"
                      value={draft.nickname ?? ''}
                      maxLength={24}
                      placeholder={session?.user.username ?? ''}
                      onChange={(event) => setDraft({ ...draft, nickname: event.target.value })}
                    />
                  </SettingRow>
                </div>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  onChange={(event) => void pickAvatar(event)}
                />
              </section>

              <section className="settings-group">
                <h2>{t('外观与语言')}</h2>
                <div className="settings-card">
                  <SettingRow label={t('界面语言')}>
                    <SelectField
                      className="lq-field setting-select"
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
                    </SelectField>
                  </SettingRow>
                  <SettingRow label={t('时区')}>
                    <SelectField
                      className="lq-field setting-select"
                      value={draft.tz}
                      onChange={(event) => setDraft({ ...draft, tz: event.target.value })}
                    >
                      {TZ_OPTIONS.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </SelectField>
                  </SettingRow>
                  <SettingRow label={t('主题')}>
                    <div className="seg theme-seg" role="group" aria-label={t('主题')}>
                      {(['system', 'light', 'dark'] as Theme[]).map((value) => (
                        <button
                          key={value}
                          type="button"
                          className={draft.theme === value ? 'on' : ''}
                          aria-pressed={draft.theme === value}
                          onClick={() => {
                            setDraft({ ...draft, theme: value });
                            applyTheme(value);
                          }}
                        >
                          {value === 'system' ? t('跟随系统') : value === 'light' ? t('浅色') : t('暗色')}
                        </button>
                      ))}
                    </div>
                  </SettingRow>
                </div>
              </section>
            </>
          )}

          {tab === 'editor' && (
            <section className="settings-group">
              <h2>{t('编辑器与列表')}</h2>
              <div className="settings-card">
                <SettingRow label={t('默认编辑模式')}>
                  <SelectField
                    className="lq-field setting-select"
                    value={draft.editor_mode}
                    onChange={(event) => setDraft({ ...draft, editor_mode: event.target.value as EditorMode })}
                  >
                    <option value="wysiwyg">{t('所见即所得')}</option>
                    <option value="sv">{t('分屏')}</option>
                    <option value="ir">{t('代码编辑')}</option>
                  </SelectField>
                </SettingRow>
                <SettingRow label={t('列表默认排序')}>
                  <SelectField
                    className="lq-field setting-select"
                    value={draft.list_sort}
                    onChange={(event) => setDraft({ ...draft, list_sort: event.target.value as ListSort })}
                  >
                    <option value="updated">{t('更新时间')}</option>
                    <option value="created">{t('创建时间')}</option>
                    <option value="title">{t('标题')}</option>
                  </SelectField>
                </SettingRow>
                <SettingRow label={t('每页条数')}>
                  <SelectField
                    className="lq-field setting-select"
                    value={draft.page_size}
                    onChange={(event) =>
                      setDraft({ ...draft, page_size: Number(event.target.value) as 20 | 50 | 100 })
                    }
                  >
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </SelectField>
                </SettingRow>
              </div>
            </section>
          )}

          {tab === 'security' && (
            <SecuritySettings
              onPasswordDone={async () => {
                // 改密成功即登出回登录页，不再弹未保存修改确认。
                bypassBlockRef.current = true;
                toast(t('密码已修改，请重新登录'));
                signOut();
                navigate('/login', { replace: true });
              }}
            />
          )}
        </div>
      </div>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title={t('离开页面')}
        body={t('当前页面有未保存的修改，离开后修改将丢失。确定离开吗？')}
        confirmText={t('离开')}
        onConfirm={() => blocker.proceed?.()}
        onClose={() => blocker.reset?.()}
      />
    </div>
  );
}

function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="setting-row">
      <div className="setting-label">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      <div className="setting-control">{children}</div>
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
  const logs = useQuery({
    queryKey: ['access-logs'],
    queryFn: ({ signal }) => api.getAccessLogs({ signal }),
  });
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
      title: t('IP 地址'),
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
            title={t('基于反向 IP 地理位置查询，无法保证百分之百精确')}
          >
            <CircleHelp size={14} aria-label={t('关于访问地点的说明')} />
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
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <label className="label" htmlFor="prev-password">{t('当前密码')}</label>
          <Input
            id="prev-password"
            className="w-full"
            type="password"
            autoComplete="current-password"
            value={previous}
            showPasswordLabel={t('显示')}
            hidePasswordLabel={t('隐藏')}
            onChange={(event) => setPrevious(event.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="new-password">{t('新密码')}</label>
          <Input
            id="new-password"
            className="w-full"
            type="password"
            autoComplete="new-password"
            value={proposed}
            showPasswordLabel={t('显示')}
            hidePasswordLabel={t('隐藏')}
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
          <Input
            id="confirm-password"
            className="w-full"
            type="password"
            autoComplete="new-password"
            value={confirm}
            showPasswordLabel={t('显示')}
            hidePasswordLabel={t('隐藏')}
            onChange={(event) => setConfirm(event.target.value)}
          />
          {confirm && confirm !== proposed && (
            <p className="caption" style={{ color: 'var(--danger)', marginTop: 5 }}>{t('两次输入的密码不一致')}</p>
          )}
        </div>
        <div>
          <Button type="submit" variant="primary" disabled={!valid || busy}>
            {busy ? t('修改中…') : t('修改密码')}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Rule({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="caption rule" style={{ color: ok ? 'var(--success-ink)' : 'var(--ink-3)' }}>
      {ok ? <Check size={13} aria-hidden /> : <Circle size={13} aria-hidden />}
      <span>{children}</span>
    </li>
  );
}
