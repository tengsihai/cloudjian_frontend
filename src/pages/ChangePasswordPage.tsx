import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../app/AuthContext';
import { useI18n } from '../app/useI18n';
import { validatePassword } from '../lib/auth';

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
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) return <Navigate to="/login?changed=1" replace />;
  if (!session) return <Navigate to="/login" replace />;

  const policyError = password ? validatePassword(password, t) : null;
  const mismatch = confirm.length > 0 && confirm !== password;
  const canSubmit = !busy && !!previous && !policyError && !mismatch && password.length > 0 && confirm.length > 0;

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
    <div className="standalone">
      <section className="login-left">
        <div className="lg-brand">
          <div className="brand-mark">云</div>
          <b>云笺</b>
        </div>
        <h1>{t('先设置一个新密码。')}</h1>
        <p>{t('首次登录或管理员重置密码后，需要改密才能进入工作台。')}</p>
      </section>
      <section className="login-right">
        <form className="login-card" onSubmit={(event) => void submit(event)}>
          <h2>{t('设置新密码')}</h2>
          <p className="sub">{t('账号：{name}', { name: session.user.username })}</p>

          {error && (
            <div className="banner error" style={{ border: 0, borderRadius: 'var(--r-sm)', marginBottom: 16 }}>
              {error}
            </div>
          )}

          <div className="form-row" style={{ marginBottom: 14 }}>
            <label className="label" htmlFor="prev-password">{t('当前密码')}</label>
            <input
              id="prev-password"
              className="field"
              type={visible ? 'text' : 'password'}
              value={previous}
              autoFocus
              autoComplete="current-password"
              disabled={busy}
              onChange={(event) => setPrevious(event.target.value)}
            />
          </div>

          <div className="form-row" style={{ marginBottom: 14 }}>
            <label className="label" htmlFor="new-password">{t('新密码')}</label>
            <div style={{ position: 'relative' }}>
              <input
                id="new-password"
                className="field"
                style={{ paddingRight: 58 }}
                type={visible ? 'text' : 'password'}
                value={password}
                autoComplete="new-password"
                disabled={busy}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="btn text sm"
                style={{ position: 'absolute', right: 5, top: 3 }}
                onClick={() => setVisible((prev) => !prev)}
              >
                {visible ? t('隐藏') : t('显示')}
              </button>
            </div>
            <p className="caption" style={{ marginTop: 6 }}>
              {t('8–20 位，需包含大写字母、小写字母和数字。')}
            </p>
            {policyError && password.length > 0 && (
              <p className="caption" style={{ color: 'var(--danger, #c0392b)', marginTop: 4 }}>{policyError}</p>
            )}
          </div>

          <div className="form-row" style={{ marginBottom: 22 }}>
            <label className="label" htmlFor="confirm-password">{t('确认新密码')}</label>
            <input
              id="confirm-password"
              className="field"
              type={visible ? 'text' : 'password'}
              value={confirm}
              autoComplete="new-password"
              disabled={busy}
              onChange={(event) => setConfirm(event.target.value)}
            />
            {mismatch && (
              <p className="caption" style={{ color: 'var(--danger, #c0392b)', marginTop: 4 }}>{t('两次输入不一致')}</p>
            )}
          </div>

          <button className="btn primary" type="submit" disabled={!canSubmit} style={{ width: '100%' }}>
            {busy ? t('提交中…') : t('设置新密码并重新登录')}
          </button>

          <div className="login-hint">{t('改密前不能进入任何业务页面，也不能跳过。')}</div>
        </form>
      </section>
    </div>
  );
}
