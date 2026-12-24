import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../lib/api';
import { setActiveLang } from '../lib/i18n';
import { setActiveTimeZone } from '../lib/format';
import { storageGet, storageSet } from '../lib/storage';
import type { Profile, ProfileDetail, Theme, UiLang } from '../lib/types';
import { useAuth } from './AuthContext';

const THEME_KEY = ['cloudjian', 'theme'].join('.');

export const DEFAULT_PROFILE: Profile = {
  ui_lang: 'zh-CN',
  nickname: null,
  avatar: null,
  tz: 'Asia/Shanghai',
  theme: 'system',
  editor_mode: 'wysiwyg',
  list_sort: 'updated',
  page_size: 20,
};

interface PreferencesContextValue {
  profile: Profile;
  loaded: boolean;
  uiLang: UiLang;
  /** 用户选择的外观偏好（可能是 system）；包含设置页未保存的即时预览。 */
  theme: Theme;
  /** 实际渲染的浅色 / 暗色，system 已按系统外观解析。 */
  resolvedTheme: 'light' | 'dark';
  applyTheme: (theme: Theme) => void;
  /** 语言即时预览：设置页改语言、顶栏切换都先走这里，落库仍由保存动作完成。 */
  applyLanguage: (lang: UiLang) => void;
  saveProfile: (patch: Partial<Profile>) => Promise<Profile>;
  refreshProfile: () => Promise<Profile>;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function readStoredTheme(): Theme {
  const stored = storageGet(THEME_KEY);
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolveTheme(theme: Theme, systemDark: boolean): 'light' | 'dark' {
  if (theme === 'system') return systemDark ? 'dark' : 'light';
  return theme;
}

/** 补齐个人偏好缺省值。 */
function normalizeProfile(profile: Profile): Profile {
  return { ...profile, nickname: profile.nickname ?? null };
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [profile, setProfile] = useState<Profile>(() => ({ ...DEFAULT_PROFILE, theme: readStoredTheme() }));
  const [systemDark, setSystemDark] = useState(systemPrefersDark);
  const [loaded, setLoaded] = useState(false);
  const [previewLang, setPreviewLang] = useState<UiLang | null>(null);
  // 主题同样先即时预览，不直接改 profile，否则设置页的「已保存」基线会跟着变，
  // 脏值判断失效（未保存的主题变更无法保存，离开时也不会提示）。
  const [previewTheme, setPreviewTheme] = useState<Theme | null>(null);
  // 偏好使用 ETag / If-Match 乐观锁；保存在 ref 中，避免连续/并发保存拿到过期闭包值。
  const profileEtagRef = useRef<string | null>(null);
  // 连续快速切换语言/主题时串行落库：后一次保存等前一次返回并复用最新 ETag，
  // 避免同一客户端并发 PUT 撞上乐观锁返回 412。
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  const applyTheme = useCallback((theme: Theme) => {
    storageSet(THEME_KEY, theme);
    setPreviewTheme(theme);
  }, []);

  const applyLanguage = useCallback((lang: UiLang) => {
    document.documentElement.lang = lang;
    setPreviewLang(lang);
  }, []);

  const applyProfile = useCallback((data: ProfileDetail) => {
    const { etag, ...raw } = data;
    const next = normalizeProfile(raw);
    profileEtagRef.current = etag;
    setProfile(next);
    setPreviewLang(null);
    setPreviewTheme(null);
    document.documentElement.lang = next.ui_lang;
    storageSet(THEME_KEY, next.theme);
    return next;
  }, []);

  const fetchProfile = useCallback(async () => {
    return applyProfile(await api.getProfile());
  }, [applyProfile]);

  const load = useCallback(async () => {
    try {
      await fetchProfile();
    } catch {
      profileEtagRef.current = null;
      setPreviewTheme(null);
      setProfile((prev) => ({ ...prev, theme: readStoredTheme() }));
    } finally {
      setLoaded(true);
    }
  }, [fetchProfile]);

  const theme = previewTheme ?? profile.theme;
  const resolvedTheme = resolveTheme(theme, systemDark);

  // system 偏好要跟随系统外观实时变化；显式选择 light / dark 时不受影响。
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.classList.toggle('dark', resolvedTheme === 'dark');
  }, [resolvedTheme]);

  useEffect(() => {
    if (session) {
      void load();
    } else {
      setLoaded(false);
      setPreviewLang(null);
      setPreviewTheme(null);
      profileEtagRef.current = null;
      document.documentElement.lang = DEFAULT_PROFILE.ui_lang;
      setProfile((prev) => ({ ...DEFAULT_PROFILE, theme: prev.theme }));
    }
  }, [session, load]);

  const saveProfile = useCallback(
    (patch: Partial<Profile>) => {
      const task = saveQueueRef.current.catch(() => undefined).then(async () => {
        const data = await api.updateProfile(patch, profileEtagRef.current);
        const { etag, ...raw } = data;
        const next = normalizeProfile(raw);
        profileEtagRef.current = etag;
        setProfile(next);
        // 落库成功后以服务端值为准，撤掉即时预览
        if (patch.theme) {
          storageSet(THEME_KEY, next.theme);
          setPreviewTheme(null);
        }
        if (patch.ui_lang) {
          setPreviewLang(null);
          document.documentElement.lang = next.ui_lang;
        }
        return next;
      });
      saveQueueRef.current = task;
      return task;
    },
    [],
  );

  const uiLang = previewLang ?? profile.ui_lang;

  useEffect(() => {
    setActiveLang(uiLang);
    document.documentElement.lang = uiLang;
  }, [uiLang]);

  useEffect(() => {
    setActiveTimeZone(profile.tz);
  }, [profile.tz]);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      profile,
      loaded,
      uiLang,
      theme,
      resolvedTheme,
      applyTheme,
      applyLanguage,
      saveProfile,
      refreshProfile: fetchProfile,
    }),
    [profile, loaded, uiLang, theme, resolvedTheme, applyTheme, applyLanguage, saveProfile, fetchProfile],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error('usePreferences must be used inside PreferencesProvider');
  return value;
}
