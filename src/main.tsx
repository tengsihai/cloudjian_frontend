import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { appRoutes } from './App';
import { AuthProvider } from './app/AuthContext';
import { PreferencesProvider, usePreferences } from './app/PreferencesContext';
import { ToastProvider } from './app/ToastContext';
// 完整字体包含 COLR/CPAL 表；拆分后的 unicode-range 子集只有 SVG 表，Windows 浏览器会显示空白 / 方框。
import '@fontsource/noto-color-emoji/emoji-400.css';
import 'katex/dist/katex.min.css';
import 'vitrea-ui/styles.css';
import './index.css';
import './styles.css';
import 'vitrea-ui/theme.css';
import './vitrea-overrides.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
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
