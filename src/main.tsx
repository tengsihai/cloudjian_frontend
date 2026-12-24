import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { appRoutes } from './App';
import { AuthProvider } from './app/AuthContext';
import { PreferencesProvider, usePreferences } from './app/PreferencesContext';
import { ToastProvider } from './app/ToastContext';
import { cleanupLegacyDrafts } from './lib/localNotes';
import { installGlobalErrorReporting } from './lib/errorReporting';
// 完整字体包含 COLR/CPAL 表；拆分后的 unicode-range 子集只有 SVG 表，Windows 浏览器会显示空白 / 方框。
import '@fontsource/noto-color-emoji/emoji-400.css';
import 'katex/dist/katex.min.css';
import 'vitrea-ui/styles.css';
import './index.css';
import './styles.css';
import 'vitrea-ui/theme.css';
import './vitrea-overrides.css';

// vitrea-ui 的 Dialog / Sheet 等组件内部调用 react-i18next 的 useTranslation；
// 应用自身文案由 PreferencesContext + lib/i18n 管理，这里只注册一个空资源实例，
// 避免「You will need to pass in an i18next instance」警告（组件内文案按 key 原样回退）。
if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    initAsync: false,
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: {} } },
    interpolation: { escapeValue: false },
  });
}

// 尽早注册全局错误监听，覆盖首屏初始化期间的脚本异常与未处理 Promise。
installGlobalErrorReporting();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // 会话内保留已打开笔记的缓存 30 分钟（切换账号时 AuthContext 会 clear），
      // 返回列表再打开同一篇可直接命中内存缓存。
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        const status = (error as { status?: number } | null)?.status;
        // 4xx 是请求或权限问题，重试只会刷屏；网络错误、超时与 5xx 重试一次。
        return (typeof status !== 'number' || status >= 500) && failureCount < 1;
      },
    },
  },
});

const router = createBrowserRouter(appRoutes);

// 一次性清理按账号隔离前遗留的全局草稿键，避免旧数据永久占用 localStorage。
cleanupLegacyDrafts();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <PreferencesProvider>
            <ThemedApp />
          </PreferencesProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);

function ThemedApp() {
  const { resolvedTheme } = usePreferences();
  const dark = resolvedTheme === 'dark';
  // 浏览器地址栏跟随应用内主题，而不是跟随系统外观。
  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? '#000000' : '#f2f2f7');
  }, [dark]);
  return <RouterProvider router={router} />;
}
