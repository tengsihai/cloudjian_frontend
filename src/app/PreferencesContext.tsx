import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../lib/api';
import { setActiveLang } from '../lib/i18n';
import type { Profile, Theme, UiLang } from '../lib/types';
import { useAuth } from './AuthContext';

const THEME_KEY = ['cloudjian', 'theme'].join('.');

export const DEFAULT_PROFILE: Profile = {
  ui_lang: 'zh-CN',
  nickname: null,
  avatar: null,
  tz: 'Asia/Shanghai',
  theme: 'light',
  editor_mode: 'ir',
  list_sort: 'updated',
  page_size: 20,
};

interface PreferencesContextValue {
  profile: Profile;
  loaded: boolean;
  uiLang: UiLang;
  theme: Theme;
  applyTheme: (theme: Theme) => void;
  /** 语言即时预览：设置页改语言、顶栏切换都先走这里，落库仍由保存动作完成。 */
  applyLanguage: (lang: UiLang) => void;
  saveProfile: (patch: Partial<Profile>) => Promise<Profile>;
  refreshProfile: () => Promise<void>;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function readStoredTheme(): Theme {
  return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
}

/** 旧版本曾把分屏存成 split；后端只认 sv，读到旧值时归一化，避免设置页下拉空白。 */
function normalizeProfile(profile: Profile): Profile {
  const next = { ...profile, nickname: profile.nickname ?? null };
  if ((profile.editor_mode as string) === 'split') return { ...next, editor_mode: 'sv' };
  return next;
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [profile, setProfile] = useState<Profile>(() => ({ ...DEFAULT_PROFILE, theme: readStoredTheme() }));
  const [loaded, setLoaded] = useState(false);
  const [previewLang, setPreviewLang] = useState<UiLang | null>(null);

  const applyTheme = useCallback((theme: Theme) => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
    setProfile((prev) => (prev.theme === theme ? prev : { ...prev, theme }));
  }, []);

  const applyLanguage = useCallback((lang: UiLang) => {
    document.documentElement.lang = lang;
    setPreviewLang(lang);
  }, []);

  const load = useCallback(async () => {
    try {
      const next = normalizeProfile(await api.getProfile());
      setProfile(next);
      setPreviewLang(null);
      document.documentElement.dataset.theme = next.theme;
      document.documentElement.lang = next.ui_lang;
      localStorage.setItem(THEME_KEY, next.theme);
    } catch {
      setProfile((prev) => ({ ...prev, theme: readStoredTheme() }));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    applyTheme(readStoredTheme());
  }, [applyTheme]);

  useEffect(() => {
    if (session) {
      void load();
    } else {
      setLoaded(false);
      setPreviewLang(null);
      document.documentElement.lang = DEFAULT_PROFILE.ui_lang;
      setProfile((prev) => ({ ...DEFAULT_PROFILE, theme: prev.theme }));
    }
  }, [session, load]);

  const saveProfile = useCallback(
    async (patch: Partial<Profile>) => {
      const next = normalizeProfile(await api.updateProfile(patch));
      setProfile(next);
      if (patch.theme) applyTheme(next.theme);
      // 落库成功后以服务端值为准，撤掉即时预览
      if (patch.ui_lang) {
        setPreviewLang(null);
        document.documentElement.lang = next.ui_lang;
      }
      return next;
    },
    [applyTheme],
  );

  const uiLang = previewLang ?? profile.ui_lang;

  useEffect(() => {
    setActiveLang(uiLang);
    document.documentElement.lang = uiLang;
  }, [uiLang]);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      profile,
      loaded,
      uiLang,
      theme: profile.theme,
      applyTheme,
      applyLanguage,
      saveProfile,
      refreshProfile: load,
    }),
    [profile, loaded, uiLang, applyTheme, applyLanguage, saveProfile, load],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error('usePreferences must be used inside PreferencesProvider');
  return value;
}
