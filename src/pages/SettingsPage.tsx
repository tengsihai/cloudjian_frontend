import { useEffect, useId, useRef, useState } from 'react';
import { useBlocker, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, SelectField, Table, Tooltip } from '../ui';
import { Input } from 'vitrea-ui/form';
import type { TableColumnsType } from '../ui';
import { Settings, LockKeyhole, CircleHelp, Type, KeyRound } from 'lucide-react';
import { api } from '../lib/api';
import { ApiError } from '../lib/errors';
import { formatDateTime } from '../lib/format';
import type {
  AccessLogItem,
  ApiKeyCreateInput,
  ApiKeyCreated,
  ApiKeyExpiresIn,
  ApiKeyItem,
  ApiKeyScope,
  ApiKeyUpdateInput,
  EditorMode,
  ListSort,
  Profile,
  Theme,
  UiLang,
} from '../lib/types';
import { useAuth } from '../app/AuthContext';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { errorText, useToast } from '../app/ToastContext';
import { fileToAvatar } from '../lib/avatar';
import { getSession } from '../lib/auth';
import { ConfirmDialog, Modal } from '../components/Overlays';
import { PasswordRules } from '../components/PasswordRules';
import { evaluatePasswordRules, passwordPolicyOk } from '../lib/passwordRules';

type Tab = 'general' | 'editor' | 'security' | 'mcp';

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
          <button type="button" className={tab === 'mcp' ? 'on' : ''} onClick={() => setTab('mcp')}>
            <KeyRound size={16} />
            <span>{t('MCP 接入')}</span>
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
                      {(draft.tz && !TZ_OPTIONS.includes(draft.tz) ? [draft.tz, ...TZ_OPTIONS] : TZ_OPTIONS).map(
                        (option) => (
                          <option key={option} value={option}>{option}</option>
                        ),
                      )}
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

          {tab === 'mcp' && <McpSettings />}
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
  const labelId = useId();
  return (
    <div className="setting-row" role="group" aria-labelledby={labelId}>
      <div className="setting-label">
        <span id={labelId}>{label}</span>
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

  const rules = evaluatePasswordRules(proposed);
  const valid = passwordPolicyOk(rules) && proposed === confirm && !!previous;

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
          <PasswordRules rules={rules} />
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



/** 个人设置 · MCP 接入：API Key 列表、创建（明文仅显示一次）、编辑 / 续期与撤销。 */
function McpSettings() {
  const { t } = useI18n();
  const { uiLang } = usePreferences();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const keys = useQuery({
    queryKey: ['api-keys'],
    queryFn: ({ signal }) => api.listApiKeys({ signal }),
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createScope, setCreateScope] = useState<'read' | 'write'>('read');
  const [createExpiresIn, setCreateExpiresIn] = useState<ApiKeyExpiresIn>('90d');
  const [creating, setCreating] = useState(false);
  const [createdKey, setCreatedKey] = useState<ApiKeyCreated | null>(null);

  const [editTarget, setEditTarget] = useState<ApiKeyItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editExpiresIn, setEditExpiresIn] = useState<'' | ApiKeyExpiresIn>('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<ApiKeyItem | null>(null);
  const [revoking, setRevoking] = useState(false);

  const expiryOptions: Array<{ value: ApiKeyExpiresIn; label: string }> = [
    { value: '7d', label: t('7 天') },
    { value: '30d', label: t('30 天') },
    { value: '90d', label: t('90 天') },
    { value: '180d', label: t('180 天') },
    { value: '365d', label: t('365 天') },
    { value: 'never', label: t('永不过期') },
  ];

  function openCreate() {
    setCreateName('');
    setCreateScope('read');
    setCreateExpiresIn('90d');
    setCreateOpen(true);
  }

  async function submitCreate() {
    const name = createName.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      const input: ApiKeyCreateInput = {
        name,
        scopes: createScope === 'write' ? ['read', 'write'] : ['read'],
        expires_in: createExpiresIn,
      };
      const created = await api.createApiKey(input);
      setCreateOpen(false);
      setCreatedKey(created);
      void queryClient.invalidateQueries({ queryKey: ['api-keys'] });
    } catch (err) {
      toast(t('创建失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setCreating(false);
    }
  }

  async function copyKey() {
    if (!createdKey) return;
    try {
      await navigator.clipboard.writeText(createdKey.key);
      toast(t('API Key 已复制'));
    } catch {
      toast(t('复制失败，请手动选择 Key'), 'error');
    }
  }

  function openEdit(item: ApiKeyItem) {
    setEditTarget(item);
    setEditName(item.name);
    setEditExpiresIn('');
  }

  const editDirty =
    !!editTarget &&
    !!editName.trim() &&
    (editName.trim() !== editTarget.name || editExpiresIn !== '');

  async function submitEdit() {
    if (!editTarget || !editDirty || savingEdit) return;
    const patch: ApiKeyUpdateInput = {};
    if (editName.trim() !== editTarget.name) patch.name = editName.trim();
    if (editExpiresIn !== '') patch.expires_in = editExpiresIn;
    if (!patch.name && !patch.expires_in) return;
    setSavingEdit(true);
    try {
      await api.updateApiKey(editTarget.key_id, patch);
      setEditTarget(null);
      toast(t('API Key 已更新'));
      void queryClient.invalidateQueries({ queryKey: ['api-keys'] });
    } catch (err) {
      toast(t('修改失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setSavingEdit(false);
    }
  }

  async function confirmRevoke() {
    if (!revokeTarget || revoking) return;
    setRevoking(true);
    try {
      await api.deleteApiKey(revokeTarget.key_id);
      setRevokeTarget(null);
      toast(t('API Key 已撤销'));
      void queryClient.invalidateQueries({ queryKey: ['api-keys'] });
    } catch (err) {
      toast(t('撤销失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setRevoking(false);
    }
  }

  const columns: TableColumnsType<ApiKeyItem> = [
    {
      title: t('名称'),
      dataIndex: 'name',
      render: (_value: string, row: ApiKeyItem) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{row.name}</span>
          <span className="caption" style={{ fontFamily: 'var(--mono)' }}>{row.prefix}</span>
        </div>
      ),
    },
    {
      title: t('权限'),
      dataIndex: 'scopes',
      width: 72,
      render: (_value: ApiKeyScope[], row: ApiKeyItem) => (
        <span>{row.scopes.includes('write') ? t('读写') : t('只读')}</span>
      ),
    },
    {
      title: t('到期时间'),
      dataIndex: 'expires_at',
      width: 150,
      render: (value: number | null) => (
        <span className="caption">{value === null ? t('永不过期') : formatDateTime(value, uiLang)}</span>
      ),
    },
    {
      title: t('最近使用'),
      dataIndex: 'last_used_at',
      width: 150,
      render: (value: number | null) => (
        <span className="caption">{value === null ? t('从未使用') : formatDateTime(value, uiLang)}</span>
      ),
    },
    {
      title: t('操作'),
      width: 108,
      render: (_value: unknown, row: ApiKeyItem) => (
        <div style={{ display: 'flex', gap: 4 }}>
          <Button type="button" variant="ghost" size="sm" onClick={() => openEdit(row)}>{t('编辑')}</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setRevokeTarget(row)}>{t('撤销')}</Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <section className="settings-group">
        <h2>{t('MCP 接入')}</h2>
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="card-title" style={{ marginBottom: 4 }}>{t('API Key')}</div>
              <p className="caption" style={{ lineHeight: 1.7 }}>
                {t('创建 API Key 后，Claude Code、Cursor 等支持远程 MCP 的 Agent 可通过 POST /mcp 访问你的笔记。明文 Key 仅在创建时显示一次，请立即保存。')}
              </p>
            </div>
            <Button type="button" variant="primary" onClick={openCreate}>{t('新建 API Key')}</Button>
          </div>
          {keys.isError ? (
            <p className="caption" style={{ color: 'var(--danger)' }}>{errorText(keys.error)}</p>
          ) : (
            <Table
              rowKey="key_id"
              columns={columns}
              dataSource={keys.data?.items ?? []}
              loading={keys.isLoading}
              pagination={false}
              size="middle"
              locale={{ emptyText: t('还没有 API Key') }}
            />
          )}
          <p className="caption" style={{ marginTop: 12, lineHeight: 1.7 }}>
            {t('只读 Key 只能列出、搜索和读取笔记；读写 Key 还可以新建与更新笔记。每个用户最多创建 20 个 Key，每个 Key 每 60 秒最多 120 次请求。')}
          </p>
        </div>
      </section>

      <Modal
        open={createOpen}
        title={t('新建 API Key')}
        onClose={() => {
          if (!creating) setCreateOpen(false);
        }}
        dismissible={!creating}
        footer={
          <>
            <Button type="button" variant="secondary" disabled={creating} onClick={() => setCreateOpen(false)}>
              {t('取消')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!createName.trim() || creating}
              onClick={() => void submitCreate()}
            >
              {creating ? t('创建中…') : t('创建')}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submitCreate();
          }}
          style={{ display: 'grid', gap: 14 }}
        >
          <div>
            <label className="label" htmlFor="mcp-key-name">{t('名称')}</label>
            <Input
              id="mcp-key-name"
              className="w-full"
              value={createName}
              maxLength={64}
              placeholder={t('例如：Claude Code')}
              onChange={(event) => setCreateName(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="mcp-key-scope">{t('权限')}</label>
            <SelectField
              id="mcp-key-scope"
              className="lq-field w-full"
              value={createScope}
              onChange={(event) => setCreateScope(event.target.value as 'read' | 'write')}
            >
              <option value="read">{t('只读')}</option>
              <option value="write">{t('读写')}</option>
            </SelectField>
            <p className="caption" style={{ marginTop: 5 }}>
              {t('只读：仅可列出、搜索、读取笔记；读写：还可新建与更新笔记。')}
            </p>
          </div>
          <div>
            <label className="label" htmlFor="mcp-key-expiry">{t('有效期')}</label>
            <SelectField
              id="mcp-key-expiry"
              className="lq-field w-full"
              value={createExpiresIn}
              onChange={(event) => setCreateExpiresIn(event.target.value as ApiKeyExpiresIn)}
            >
              {expiryOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </SelectField>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!createdKey}
        title={t('API Key 已创建')}
        width={520}
        onClose={() => setCreatedKey(null)}
        footer={
          <Button type="button" variant="primary" onClick={() => setCreatedKey(null)}>
            {t('我已保存')}
          </Button>
        }
      >
        {createdKey && (
          <div style={{ display: 'grid', gap: 12 }}>
            <p className="caption" style={{ lineHeight: 1.7, color: 'var(--danger)' }}>
              {t('此 Key 仅显示一次，请立即复制保存；关闭后无法再次查看。')}
            </p>
            <div
              style={{
                padding: '10px 12px',
                border: '1px solid var(--subtle)',
                borderRadius: 'var(--r-sm)',
                background: 'var(--base)',
                fontFamily: 'var(--mono)',
                fontSize: 13,
                wordBreak: 'break-all',
              }}
            >
              {createdKey.key}
            </div>
            <div>
              <Button type="button" variant="secondary" onClick={() => void copyKey()}>
                {t('复制 API Key')}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!editTarget}
        title={t('编辑 API Key')}
        onClose={() => {
          if (!savingEdit) setEditTarget(null);
        }}
        dismissible={!savingEdit}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={savingEdit}
              onClick={() => setEditTarget(null)}
            >
              {t('取消')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!editDirty || savingEdit}
              onClick={() => void submitEdit()}
            >
              {savingEdit ? t('保存中…') : t('保存')}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submitEdit();
          }}
          style={{ display: 'grid', gap: 14 }}
        >
          <div>
            <label className="label" htmlFor="mcp-key-edit-name">{t('名称')}</label>
            <Input
              id="mcp-key-edit-name"
              className="w-full"
              value={editName}
              maxLength={64}
              onChange={(event) => setEditName(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="mcp-key-edit-expiry">{t('有效期')}</label>
            <SelectField
              id="mcp-key-edit-expiry"
              className="lq-field w-full"
              value={editExpiresIn}
              onChange={(event) => setEditExpiresIn(event.target.value as '' | ApiKeyExpiresIn)}
            >
              <option value="">{t('保持不变')}</option>
              {expiryOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </SelectField>
            <p className="caption" style={{ marginTop: 5 }}>
              {t('修改有效期会按当前到期时间续期；已过期或永不过期的 Key 从当前时间起算。')}
            </p>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!revokeTarget}
        title={t('撤销 API Key')}
        body={t('撤销「{name}」后，使用该 Key 的 Agent 将立即无法访问你的笔记，且无法恢复。', {
          name: revokeTarget?.name ?? '',
        })}
        confirmText={t('撤销')}
        busy={revoking}
        onConfirm={() => void confirmRevoke()}
        onClose={() => {
          if (!revoking) setRevokeTarget(null);
        }}
      />
    </>
  );
}
