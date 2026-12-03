import { useCallback } from 'react';
import { translate } from '../lib/i18n';
import { usePreferences } from './PreferencesContext';

/** 按当前界面语言取文案；`t('中文原文')` 即键，缺失翻译时回退中文。 */
export function useI18n() {
  const { uiLang } = usePreferences();
  const t = useCallback(
    (zh: string, vars?: Record<string, string | number>) => translate(uiLang, zh, vars),
    [uiLang],
  );
  return { t, lang: uiLang };
}
