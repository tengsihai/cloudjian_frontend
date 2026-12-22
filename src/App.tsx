import { Navigate, type RouteObject } from 'react-router-dom';
import { RequireAdmin, RequireAuth } from './app/AuthContext';
import { AppShell } from './components/AppShell';
import { AdminIndexPage } from './pages/AdminIndexPage';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { ForbiddenPage, NotFoundPage, RouteErrorPage } from './pages/ErrorPages';
import { FileLinkPage } from './pages/FileLinkPage';
import { LoginPage } from './pages/LoginPage';
import { NotesPage } from './pages/NotesPage';
import { NotebookManagePage } from './pages/NotebookManagePage';
import { PublicNotePage } from './pages/PublicNotePage';
import { SettingsPage } from './pages/SettingsPage';

/**
 * 路由表以 data router（createBrowserRouter）消费：设置页等需要离开确认的页面
 * 通过 `useBlocker` 拦截站内导航，声明式 `<Routes>` 不支持 blocker。
 */
export const appRoutes: RouteObject[] = [
  {
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/change-password', element: <ChangePasswordPage /> },
      { path: '/p/:token', element: <PublicNotePage /> },
      { path: '/403', element: <ForbiddenPage /> },
      { path: '/404', element: <NotFoundPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/files/:fileId', element: <FileLinkPage /> },
          {
            element: <AppShell />,
            children: [
              { path: '/', element: <Navigate to="/notes" replace /> },
              { path: '/notes', element: <NotesPage scope="mine" /> },
              { path: '/notes/:noteId', element: <NotesPage scope="mine" /> },
              { path: '/shared', element: <NotesPage scope="shared" /> },
              { path: '/shared/:noteId', element: <NotesPage scope="shared" /> },
              { path: '/notebooks/manage', element: <NotebookManagePage /> },
              { path: '/settings', element: <SettingsPage /> },
              {
                element: <RequireAdmin />,
                children: [
                  { path: '/admin', element: <Navigate to="/admin/users" replace /> },
                  { path: '/admin/users', element: <AdminUsersPage /> },
                  { path: '/admin/index', element: <AdminIndexPage /> },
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
