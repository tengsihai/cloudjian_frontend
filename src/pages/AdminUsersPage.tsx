import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Dropdown, IconButton, SelectField, Table, Tooltip } from '../ui';
import { Input } from 'vitrea-ui/form';
import type { MenuProps, TableColumnsType } from '../ui';
import { Ellipsis, Search, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, percent } from '../lib/format';
import type { AdminUser } from '../lib/types';
import { useAuth } from '../app/AuthContext';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { useTaskCenter } from '../app/TaskCenter';
import { errorText, useToast } from '../app/ToastContext';
import { ConfirmDialog, Modal } from '../components/Overlays';
import { copyText } from '../lib/codeCopy';
import { evaluatePasswordRules, passwordPolicyOk } from '../lib/passwordRules';
import { EmptyState } from '../components/EmptyState';

const STATUS_LABEL: Record<AdminUser['status'], string> = {
  active: '正常',
  disabled: '已禁用',
  FORCE_CHANGE_PASSWORD: '待改密',
  deleting: '删除中',
};

const STATUS_CLASS: Record<AdminUser['status'], string> = {
  active: 'ok',
  disabled: 'neutral',
  FORCE_CHANGE_PASSWORD: 'warn',
  deleting: 'bad',
};

export function AdminUsersPage() {
  const { uiLang } = usePreferences();
  const { toast } = useToast();
  const { t } = useI18n();
  const { track } = useTaskCenter();
  const { session, signOut } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<(AdminUser & { new_password?: string | null }) | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setQuery(q.trim());
      setPage(1);
    }, 220);
    return () => window.clearTimeout(id);
  }, [q]);

  const users = useQuery({
    queryKey: ['admin-users', query, status, page],
    queryFn: ({ signal }) =>
      api.getAdminUsers(
        { q: query || undefined, status: status || undefined, page, page_size: 20 },
        { signal },
      ),
    // 重置密码弹窗打开时暂停轮询：重置自己后旧会话立即失效，避免弹窗里的
    // 一次性新密码还没复制就被 401 重定向冲掉。
    refetchInterval: resetTarget ? false : 4000,
  });

  const patch = useMutation({
    mutationFn: ({
      uuid,
      username,
      body,
    }: {
      uuid: string;
      username: string;
      body: { status?: 'active' | 'disabled'; role?: 'admin' | 'user' };
    }) => api.updateUser(uuid, body, username),
    onSuccess: () => {
      toast(t('用户已更新'));
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => toast(t('更新失败：{msg}', { msg: errorText(err) }), 'error'),
  });

  const reset = useMutation({
    mutationFn: ({ uuid, password }: { uuid: string; password?: string }) => api.resetPassword(uuid, password),
    onSuccess: (result, variables) => {
      const isSelf = variables.uuid === session?.user.user_uuid;
      if (result.new_password) {
        // 服务端生成的密码只返回一次：留在弹窗里展示并允许复制。
        setResetTarget((prev) => (prev ? { ...prev, new_password: result.new_password } : prev));
        return;
      }
      // 管理员自带新密码时 new_password 为 null：关闭弹窗并给出明确成功反馈。
      setResetTarget(null);
      toast(t(isSelf ? '密码已重置，请重新登录' : '密码已重置'));
      if (isSelf) {
        signOut();
        navigate('/login', { replace: true });
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => toast(t('重置失败：{msg}', { msg: errorText(err) }), 'error'),
  });

  async function remove() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusy(true);
    try {
      const { job_id } = await api.deleteUser(target.user_uuid, target.username);
      track(job_id, {
        type: 'delete_user',
        target: target.username,
        userUuid: target.user_uuid,
        onFinish: () => {
          void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
        },
        retry: async () => {
          const retried = await api.deleteUser(target.user_uuid, target.username);
          return retried.job_id;
        },
      });
      toast(t('已提交删除任务，进度见任务中心'));
      setDeleteTarget(null);
      setTyped('');
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (err) {
      toast(t('删除失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  const columns: TableColumnsType<AdminUser> = [
    {
      title: t('用户名'),
      dataIndex: 'username',
      render: (_value, row) => (
        <div>
          <b style={{ fontWeight: 500 }}>{row.username}</b>
          {row.email && <div className="caption">{row.email}</div>}
        </div>
      ),
    },
    {
      title: t('角色'),
      dataIndex: 'role',
      width: 90,
      render: (value: AdminUser['role']) => (
        <span className={`badge ${value === 'admin' ? 'info' : 'neutral'}`}>
          {value === 'admin' ? t('管理员') : t('成员')}
        </span>
      ),
    },
    {
      title: t('状态'),
      dataIndex: 'status',
      width: 180,
      render: (value: AdminUser['status'], row) => (
        <div>
          <span className={`badge ${STATUS_CLASS[value]}`}>{t(STATUS_LABEL[value])}</span>
          {value === 'deleting' && (
            <div style={{ marginTop: 6, width: 130 }}>
              {row.progress ? (
                <>
                  <div className="progress">
                    <span style={{ width: `${percent(row.progress.done, row.progress.total)}%` }} />
                  </div>
                  <span className="caption">{row.progress.done} / {row.progress.total}</span>
                </>
              ) : (
                <span className="caption">{t('准备中')}</span>
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      title: t('创建时间'),
      dataIndex: 'created_at',
      width: 160,
      render: (value: number) => <span className="caption">{formatDateTime(value, uiLang)}</span>,
    },
    {
      title: t('最近登录'),
      dataIndex: 'last_login_at',
      width: 160,
      render: (value: number | null) => <span className="caption">{formatDateTime(value, uiLang)}</span>,
    },
    {
      title: t('登录 IP'),
      dataIndex: 'last_login_ip',
      width: 150,
      render: (value: string | null) =>
        value ? (
          <span className="caption" style={{ fontFamily: 'var(--mono)' }}>
            {value}
          </span>
        ) : (
          <span className="caption">—</span>
        ),
    },
    {
      title: t('登录地点'),
      dataIndex: 'last_login_region',
      width: 150,
      render: (value: string | null | undefined) => (
        <span className="caption">{value?.trim() ? value : '—'}</span>
      ),
    },
    {
      title: t('操作'),
      key: 'actions',
      width: 70,
      render: (_value, row) => (
        <RowActions
          user={row}
          onReset={() => {
            setResetTarget(row);
            reset.reset();
          }}
          onDelete={() => {
            setDeleteTarget(row);
            setTyped('');
          }}
          onPatch={(body) => patch.mutate({ uuid: row.user_uuid, username: row.username, body })}
        />
      ),
    },
  ];

  return (
    <div className="admin-page">
      <div className="page-head">
        <div>
          <h1>{t('用户管理')}</h1>
        </div>
        <span className="sp" />
        <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus size={15} /> {t('新建用户')}
        </Button>
      </div>

      <div className="toolbar">
        <div style={{ position: 'relative', width: 280 }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: 8, color: 'var(--ink-3)' }} />
          <Input
            className="w-full pl-8"
            placeholder={t('按用户名前缀搜索')}
            value={q}
            onChange={(event) => setQ(event.target.value)}
          />
        </div>
        <SelectField className="select" aria-label={t('筛选')} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
          <option value="">{t('全部状态')}</option>
          <option value="active">{t('正常')}</option>
          <option value="disabled">{t('已禁用')}</option>
          <option value="FORCE_CHANGE_PASSWORD">{t('待改密')}</option>
          <option value="deleting">{t('删除中')}</option>
        </SelectField>
        <span className="sp" />
        <span className="caption">{t('第 {page} 页', { page })}</span>
        <Button type="button" variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((prev) => prev - 1)}>
          {t('上一页')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!users.data?.has_more}
          onClick={() => setPage((prev) => prev + 1)}
        >
          {t('下一页')}
        </Button>
      </div>

      {users.isError ? (
        <EmptyState title={t('用户列表加载失败')} hint={errorText(users.error)} />
      ) : (
        <Table
          rowKey="user_uuid"
          columns={columns}
          dataSource={users.data?.items ?? []}
          loading={users.isLoading}
          pagination={false}
          size="middle"
          locale={{ emptyText: t('没有匹配的用户') }}
        />
      )}

      <CreateUserModal
        open={createOpen}
        busy={creating}
        onClose={() => {
          if (!creating) setCreateOpen(false);
        }}
        onSubmit={async (input) => {
          if (creating) return;
          setCreating(true);
          try {
            await api.createUser(input);
            toast(t('用户已创建，首次登录需设置新密码'));
            setCreateOpen(false);
            await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
          } catch (err) {
            toast(t('创建失败：{msg}', { msg: errorText(err) }), 'error');
          } finally {
            setCreating(false);
          }
        }}
      />

      <ResetPasswordModal
        user={resetTarget}
        busy={reset.isPending}
        onClose={() => {
          const closed = resetTarget;
          setResetTarget(null);
          reset.reset();
          if (!closed?.new_password) return;
          if (closed.user_uuid === session?.user.user_uuid) {
            // 重置自己的密码后旧会话已失效，关闭一次性密码弹窗后回登录页。
            toast(t('密码已重置，请重新登录'));
            signOut();
            navigate('/login', { replace: true });
            return;
          }
          void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
        }}
        onSubmit={(password) => resetTarget && reset.mutate({ uuid: resetTarget.user_uuid, password })}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        title={t('删除用户')}
        body={
          deleteTarget
            ? t('删除后不可恢复：{name} 的全部内容会进入清理任务，公开链接立即失效，旧凭证失效。请输入目标用户名确认。', { name: deleteTarget.username })
            : ''
        }
        confirmText={t('删除用户')}
        busy={busy}
        requireText={deleteTarget?.username}
        typed={typed}
        onTyped={setTyped}
        onClose={() => {
          setDeleteTarget(null);
          setTyped('');
        }}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

function RowActions({
  user,
  onReset,
  onDelete,
  onPatch,
}: {
  user: AdminUser;
  onReset: () => void;
  onDelete: () => void;
  onPatch: (body: { status?: 'active' | 'disabled'; role?: 'admin' | 'user' }) => void;
}) {
  const { t } = useI18n();
  const items: MenuProps['items'] = [
    { key: 'reset', label: t('重置密码') },
    {
      key: 'status',
      label: user.status === 'disabled' ? t('启用账号') : t('禁用账号'),
      disabled: user.status === 'deleting',
    },
    {
      key: 'role',
      label: user.role === 'admin' ? t('设为成员') : t('设为管理员'),
      disabled: user.status === 'deleting',
    },
  ];
  if (user.role === 'user' && user.status !== 'deleting') {
    items.push({ type: 'divider' }, { key: 'delete', label: t('删除用户'), danger: true });
  }
  return (
    <Tooltip title={t('更多操作')}>
      <span>
        <Dropdown
          trigger={['click']}
          placement="bottomRight"
          menu={{
            items,
            onClick: ({ key }) => {
              if (key === 'reset') onReset();
              if (key === 'delete') onDelete();
              if (key === 'status') onPatch({ status: user.status === 'disabled' ? 'active' : 'disabled' });
              if (key === 'role') onPatch({ role: user.role === 'admin' ? 'user' : 'admin' });
            },
          }}
        >
          <IconButton label={t('更多操作')}>
            <Ellipsis size={16} />
          </IconButton>
        </Dropdown>
      </span>
    </Tooltip>
  );
}

/** 生成符合密码策略（8–20 位，含大写/小写/数字）的随机初始密码。 */
function randomPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const pick = (source: string) => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return source[buf[0] % source.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits)];
  while (chars.length < 14) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function CreateUserModal({
  open,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (input: { username: string; initial_password: string; email?: string; role: 'admin' | 'user' }) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'user'>('user');
  const { t } = useI18n();

  useEffect(() => {
    if (open) {
      setUsername('');
      setPassword('');
      setEmail('');
      setRole('user');
    }
  }, [open]);

  const validPassword = passwordPolicyOk(evaluatePasswordRules(password));
  const valid = !!username.trim() && validPassword;

  return (
    <Modal
      open={open}
      title={t('新建用户')}
      width={480}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>{t('取消')}</Button>
          <Button
            type="button"
            variant="primary"
            disabled={!valid || busy}
            onClick={() =>
              onSubmit({
                username: username.trim(),
                initial_password: password,
                email: email.trim() || undefined,
                role,
              })
            }
          >
            {busy ? t('创建中…') : t('创建用户')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <label className="label" htmlFor="admin-new-username">{t('用户名')}</label>
          <Input id="admin-new-username" className="w-full" value={username} onChange={(event) => setUsername(event.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="admin-new-password">{t('初始密码')}</label>
          <div className="row" style={{ gap: 8 }}>
            <Input
              id="admin-new-password"
              className="flex-1"
              type="text"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <Button type="button" variant="secondary" size="sm" onClick={() => setPassword(randomPassword())}>
              {t('随机生成')}
            </Button>
          </div>
          <p className="caption" style={{ marginTop: 5, color: password && !validPassword ? 'var(--danger)' : undefined }}>
            {t('8–20 位，含大写、小写和数字。首次登录会强制改密。')}
          </p>
        </div>
        <div>
          <label className="label" htmlFor="admin-new-email">{t('邮箱（选填）')}</label>
          <Input id="admin-new-email" className="w-full" value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <div>
          <span className="label">{t('角色')}</span>
          <SelectField className="lq-field" aria-label={t('角色')} value={role} onChange={(event) => setRole(event.target.value as 'admin' | 'user')}>
            <option value="user">{t('成员')}</option>
            <option value="admin">{t('管理员')}</option>
          </SelectField>
        </div>
      </div>
    </Modal>
  );
}

function ResetPasswordModal({
  user,
  busy,
  onClose,
  onSubmit,
}: {
  user: (AdminUser & { new_password?: string | null }) | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (password?: string) => void;
}) {
  const { toast } = useToast();
  const { t } = useI18n();
  const [mode, setMode] = useState<'generate' | 'custom'>('generate');
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (user) {
      setMode('generate');
      setPassword('');
    }
  }, [user]);

  const result = user?.new_password;
  const customValid = passwordPolicyOk(evaluatePasswordRules(password));

  return (
    <Modal
      open={!!user}
      title={result ? t('新密码（仅显示一次）') : t('重置密码 · {name}', { name: user?.username ?? '' })}
      width={440}
      onClose={onClose}
      footer={
        result ? (
          <Button type="button" variant="primary" onClick={onClose}>{t('我已保存')}</Button>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={onClose}>{t('取消')}</Button>
            <Button
              type="button"
              variant="primary"
              disabled={busy || (mode === 'custom' && !customValid)}
              onClick={() => onSubmit(mode === 'custom' ? password : undefined)}
            >
              {busy ? t('重置中…') : t('重置密码')}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div>
          <p className="caption" style={{ marginBottom: 10 }}>
            {t('关闭后无法再次查看，请立即复制并安全地交给用户。用户下次登录需改密。')}
          </p>
          <div className="row" style={{ gap: 8 }}>
            <code className="lq-field" style={{ fontFamily: 'var(--mono)' }}>{result}</code>
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                const ok = await copyText(result);
                if (ok) toast(t('已复制'));
                else toast(t('复制失败，请手动选择复制'), 'error');
              }}
            >
              {t('复制')}
            </Button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          <label className="row" style={{ gap: 8 }}>
            <input type="radio" name="reset-password-mode" checked={mode === 'generate'} onChange={() => setMode('generate')} />
            {t('由服务端生成随机密码')}
          </label>
          <label className="row" style={{ gap: 8 }}>
            <input type="radio" name="reset-password-mode" checked={mode === 'custom'} onChange={() => setMode('custom')} />
            {t('自定义新密码')}
          </label>
          {mode === 'custom' && (
            <div>
              <Input
                className="w-full"
                type="text"
                value={password}
                placeholder={t('8–20 位，含大写、小写和数字')}
                onChange={(event) => setPassword(event.target.value)}
              />
              {password && !customValid && (
                <p className="caption" style={{ color: 'var(--danger)', marginTop: 5 }}>{t('密码不满足规则')}</p>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
