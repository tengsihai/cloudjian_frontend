import type { ReactNode } from 'react';
import { Check, Circle } from 'lucide-react';
import type { PasswordRuleState } from '../lib/passwordRules';
import { useI18n } from '../app/useI18n';

export function PasswordRules({ rules }: { rules: PasswordRuleState }) {
  const { t } = useI18n();
  return (
    <ul style={{ listStyle: 'none', marginTop: 8, display: 'grid', gap: 4 }}>
      <Rule ok={rules.length}>{t('8–20 位')}</Rule>
      <Rule ok={rules.upper}>{t('包含大写字母')}</Rule>
      <Rule ok={rules.lower}>{t('包含小写字母')}</Rule>
      <Rule ok={rules.digit}>{t('包含数字')}</Rule>
    </ul>
  );
}

function Rule({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="caption rule" style={{ color: ok ? 'var(--success-ink)' : 'var(--ink-3)' }}>
      {ok ? <Check size={13} aria-hidden /> : <Circle size={13} aria-hidden />}
      <span>{children}</span>
    </li>
  );
}
