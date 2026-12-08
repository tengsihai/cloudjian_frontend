import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ConfigProvider, theme as antdTheme } from 'antd';
import App from './App';
import { AuthProvider } from './app/AuthContext';
import { PreferencesProvider, usePreferences } from './app/PreferencesContext';
import { ToastProvider } from './app/ToastContext';
import 'katex/dist/katex.min.css';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        const status = (error as { status?: number } | null)?.status;
        // 4xx 是请求或权限问题，重试只会刷屏；网络错误与 5xx 重试一次。
        return (typeof status !== 'number' || status >= 500) && failureCount < 1;
      },
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <PreferencesProvider>
              <ThemedApp />
            </PreferencesProvider>
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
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
      ?.setAttribute('content', dark ? '#1c1c1e' : '#f5f5f7');
  }, [dark]);
  return (
    <ConfigProvider
      theme={{
        algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          // 与 styles.css 的 Apple 语义色保持同一套值，组件库不出现默认蓝。
          colorPrimary: dark ? '#a6ce8b' : '#4c7a45',
          colorInfo: dark ? '#64d2ff' : '#0071e3',
          colorSuccess: dark ? '#30d158' : '#1f7d36',
          colorWarning: dark ? '#ffb340' : '#c93400',
          colorError: dark ? '#ff6961' : '#d70015',
          colorBgBase: dark ? '#1c1c1e' : '#f5f5f7',
          colorBgContainer: dark ? '#242426' : '#ffffff',
          colorBgElevated: dark ? '#2c2c2e' : '#ffffff',
          colorBgSpotlight: dark ? '#3a3a3c' : '#1d1d1f',
          colorText: dark ? '#f5f5f7' : '#1d1d1f',
          colorTextSecondary: dark ? '#c7c7cc' : '#515154',
          colorTextTertiary: dark ? '#aeaeb2' : '#6e6e73',
          colorBorder: dark ? 'rgba(255,255,255,0.24)' : 'rgba(60,60,67,0.26)',
          colorBorderSecondary: dark ? 'rgba(84,84,88,0.65)' : 'rgba(60,60,67,0.12)',
          colorFillSecondary: dark ? 'rgba(118,118,128,0.24)' : 'rgba(118,118,128,0.12)',
          borderRadius: 7,
          borderRadiusLG: 12,
          borderRadiusSM: 6,
          controlHeight: 30,
          controlHeightSM: 24,
          fontSize: 13,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", "Noto Sans JP", sans-serif',
        },
        components: {
          Button: { primaryShadow: 'none', defaultShadow: 'none', fontWeight: 500 },
          Table: { headerBg: 'transparent', rowHoverBg: dark ? '#2c2c2e' : '#f5f5f7' },
          Tooltip: { borderRadius: 7 },
          Modal: { borderRadiusLG: 14 },
          Dropdown: { borderRadiusLG: 10 },
        },
      }}
    >
      <App />
    </ConfigProvider>
  );
}
