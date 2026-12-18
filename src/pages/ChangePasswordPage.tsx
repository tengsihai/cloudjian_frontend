import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Check, Circle } from 'lucide-react';
import { useAuth } from '../app/AuthContext';
import { useI18n } from '../app/useI18n';
import { Input } from 'vitrea-ui/form';
import { Button } from '../ui';

/**
 * 首登 / 管理员重置密码后的强制改密页。
 * 注册表 `must_change_password=true` 时，除本页改密接口外的 JWT 路由一律
 * 428，前端由此跳到本页；改密走 `POST /profile/password`，不再直连 Cognito
 * NEW_PASSWORD_REQUIRED 挑战（共同文档 02 §3.3、04「修改密码」）。
 */
export function ChangePasswordPage() {
  const { session, changePassword, signOut } = useAuth();
  const { t } = useI18n();
  const [previous, setPrevious] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) return <Navigate to="/login?changed=1" replace />;
  if (!session) return <Navigate to="/login" replace />;

  const rules = {
    length: password.length >= 8 && password.length <= 20,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    digit: /\d/.test(password),
  };
  const policyOk = rules.length && rules.upper && rules.lower && rules.digit;
  const mismatch = confirm.length > 0 && confirm !== password;
  const canSubmit = !busy && !!previous && policyOk && !mismatch && password.length > 0 && confirm.length > 0;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await changePassword(previous, password);
      // 改密写入 password_changed_at 后本次 Token 立即失效，必须重新登录
      setDone(true);
      signOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('改密失败，请稍后重试'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={(event) => void submit(event)}>
          <div className="login-brand">
            <div className="brand-mark">云</div>
            <b>{t('云笺')}</b>
          </div>
          <h1>{t('设置新密码')}</h1>
          <p className="sub">{t('账号：{name}', { name: session.user.username })}</p>

          {error && (
            <div className="banner error" style={{ border: 0, borderRadius: 'var(--r-sm)', marginBottom: 16 }}>
              {error}
            </div>
          )}

          <div className="form-row" style={{ marginBottom: 14 }}>
            <label className="label" htmlFor="prev-password">{t('当前密码')}</label>
            <Input
              id="prev-password"
              className="w-full"
              type="password"
              value={previous}
              autoFocus
              autoComplete="current-password"
              disabled={busy}
              showPasswordLabel={t('显示')}
              hidePasswordLabel={t('隐藏')}
              onChange={(event) => setPrevious(event.target.value)}
            />
          </div>

          <div className="form-row" style={{ marginBottom: 14 }}>
            <label className="label" htmlFor="new-password">{t('新密码')}</label>
            <Input
              id="new-password"
              className="w-full"
              type="password"
              value={password}
              autoComplete="new-password"
              disabled={busy}
              showPasswordLabel={t('显示')}
              hidePasswordLabel={t('隐藏')}
              onChange={(event) => setPassword(event.target.value)}
            />
            <ul style={{ listStyle: 'none', marginTop: 8, display: 'grid', gap: 4 }}>
              <Rule ok={rules.length}>{t('8–20 位')}</Rule>
              <Rule ok={rules.upper}>{t('包含大写字母')}</Rule>
              <Rule ok={rules.lower}>{t('包含小写字母')}</Rule>
              <Rule ok={rules.digit}>{t('包含数字')}</Rule>
            </ul>
          </div>

          <div className="form-row" style={{ marginBottom: 22 }}>
            <label className="label" htmlFor="confirm-password">{t('确认新密码')}</label>
            <Input
              id="confirm-password"
              className="w-full"
              type="password"
              value={confirm}
              autoComplete="new-password"
              disabled={busy}
              showPasswordLabel={t('显示')}
              hidePasswordLabel={t('隐藏')}
              onChange={(event) => setConfirm(event.target.value)}
            />
            {mismatch && (
              <p className="caption" style={{ color: 'var(--danger, #c0392b)', marginTop: 4 }}>{t('两次输入不一致')}</p>
            )}
          </div>

          <Button type="submit" variant="primary" size="lg" className="login-submit w-full" disabled={!canSubmit}>
            {busy ? t('提交中…') : t('设置新密码并重新登录')}
          </Button>

          <div className="login-hint">{t('改密前不能进入任何业务页面，也不能跳过。')}</div>
        </form>
    </div>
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
