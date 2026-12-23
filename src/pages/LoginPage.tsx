import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/AuthContext';
import { useI18n } from '../app/useI18n';
import { Input } from 'vitrea-ui/form';
import { Button } from '../ui';
import { safeLoginRedirect } from '../lib/auth';

export function LoginPage() {
  const { session, signIn } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoHint, setDemoHint] = useState('');

  useEffect(() => {
    if (!import.meta.env.VITE_USER_POOL_ID || !import.meta.env.VITE_CLIENT_ID) {
      let alive = true;
      void import('../lib/demoAuth').then(({ DEMO_LOGIN_HINT }) => {
        if (alive) setDemoHint(DEMO_LOGIN_HINT);
      }).catch(() => {});
      return () => {
        alive = false;
      };
    }
    return undefined;
  }, []);

  const params = new URLSearchParams(location.search);
  const from = safeLoginRedirect(params.get('redirect'));
  const changed = params.get('changed') === '1';
  const accountChanged = params.get('notice') === 'account-changed';
  if (session) return <Navigate to={session.mustChangePassword ? '/change-password' : from} replace />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const next = await signIn(username, password);
      navigate(next.mustChangePassword ? '/change-password' : from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t('登录失败，请稍后重试'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <div className="brand-mark">云</div>
          <b>{t('云笺')}</b>
        </div>
        <h1>{t('登录云笺')}</h1>

        {(accountChanged || changed) && !error && (
          <div className="banner" style={{ border: 0, borderRadius: 'var(--r-sm)', marginBottom: 14 }}>
            {accountChanged ? t('账号状态已变更，请重新登录。') : t('密码已修改，请用新密码登录。')}
          </div>
        )}

        {error && (
          <div className="banner error" role="alert" style={{ border: 0, borderRadius: 'var(--r-sm)', marginBottom: 14 }}>
            {error}
          </div>
        )}

        <div className="form-row" style={{ marginBottom: 12 }}>
          <label className="label" htmlFor="username">{t('用户名')}</label>
          <Input
            id="username"
            className="w-full"
            value={username}
            autoFocus
            autoComplete="username"
            disabled={busy}
            onChange={(event) => setUsername(event.target.value)}
          />
        </div>

        <div className="form-row" style={{ marginBottom: 20 }}>
          <label className="label" htmlFor="password">{t('密码')}</label>
          <Input
            id="password"
            className="w-full"
            type="password"
            value={password}
            autoComplete="current-password"
            disabled={busy}
            showPasswordLabel={t('显示')}
            hidePasswordLabel={t('隐藏')}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="login-submit w-full"
          disabled={busy || !username || !password}
        >
          {busy ? t('登录中…') : t('登录')}
        </Button>

        {demoHint && (
          <div className="login-hint">{t('演示账号：{hint}', { hint: demoHint })}</div>
        )}
      </form>
    </div>
  );
}
