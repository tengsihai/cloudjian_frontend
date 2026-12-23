import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, type RouteObject } from 'react-router-dom';
import { RequireAdmin, RequireAuth } from './app/AuthContext';
import { useI18n } from './app/useI18n';
import { AppShell } from './components/AppShell';
import { ForbiddenPage, NotFoundPage, RouteErrorPage } from './pages/ErrorPages';

const AdminIndexPage = lazy(() => import('./pages/AdminIndexPage').then((m) => ({ default: m.AdminIndexPage })));
const AdminUsersPage = lazy(() => import('./pages/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })));
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage').then((m) => ({ default: m.ChangePasswordPage })));
const FileLinkPage = lazy(() => import('./pages/FileLinkPage').then((m) => ({ default: m.FileLinkPage })));
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const NotesPage = lazy(() => import('./pages/NotesPage').then((m) => ({ default: m.NotesPage })));
const NotebookManagePage = lazy(() => import('./pages/NotebookManagePage').then((m) => ({ default: m.NotebookManagePage })));
const PublicNotePage = lazy(() => import('./pages/PublicNotePage').then((m) => ({ default: m.PublicNotePage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function RouteLoading() {
  const { t } = useI18n();
  return (
    <div className="route-loading" role="status" aria-live="polite">
      {t('加载中…')}
    </div>
  );
}

/** 每个路由元素各自包 Suspense，子路由加载时保留 AppShell 侧栏，不整页闪回。 */
function withSuspense(element: ReactNode) {
  return <Suspense fallback={<RouteLoading />}>{element}</Suspense>;
}

/**
 * 路由表以 data router（createBrowserRouter）消费：设置页等需要离开确认的页面
 * 通过 `useBlocker` 拦截站内导航，声明式 `<Routes>` 不支持 blocker。
 */
export const appRoutes: RouteObject[] = [
  {
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/login', element: withSuspense(<LoginPage />) },
      { path: '/change-password', element: withSuspense(<ChangePasswordPage />) },
      { path: '/p/:token', element: withSuspense(<PublicNotePage />) },
      { path: '/403', element: <ForbiddenPage /> },
      { path: '/404', element: <NotFoundPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/files/:fileId', element: withSuspense(<FileLinkPage />) },
          {
            element: <AppShell />,
            children: [
              { path: '/', element: <Navigate to="/notes" replace /> },
              { path: '/notes', element: withSuspense(<NotesPage scope="mine" />) },
              { path: '/notes/:noteId', element: withSuspense(<NotesPage scope="mine" />) },
              { path: '/shared', element: withSuspense(<NotesPage scope="shared" />) },
              { path: '/shared/:noteId', element: withSuspense(<NotesPage scope="shared" />) },
              { path: '/notebooks/manage', element: withSuspense(<NotebookManagePage />) },
              { path: '/settings', element: withSuspense(<SettingsPage />) },
              {
                element: <RequireAdmin />,
                children: [
                  { path: '/admin', element: <Navigate to="/admin/users" replace /> },
                  { path: '/admin/users', element: withSuspense(<AdminUsersPage />) },
                  { path: '/admin/index', element: withSuspense(<AdminIndexPage />) },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <Navigate to="/404" replace /> },
    ],
  },
];
