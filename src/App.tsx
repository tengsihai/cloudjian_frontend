import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAdmin, RequireAuth } from './app/AuthContext';
import { AppShell } from './components/AppShell';
import { AdminIndexPage } from './pages/AdminIndexPage';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { ForbiddenPage, NotFoundPage } from './pages/ErrorPages';
import { FileLinkPage } from './pages/FileLinkPage';
import { GraphPage } from './pages/GraphPage';
import { LoginPage } from './pages/LoginPage';
import { NotesPage } from './pages/NotesPage';
import { NotebookManagePage } from './pages/NotebookManagePage';
import { PublicNotePage } from './pages/PublicNotePage';
import { SettingsPage } from './pages/SettingsPage';
import { TemporaryRecoveryPage } from './pages/TemporaryRecoveryPage';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route path="/p/:token" element={<PublicNotePage />} />
      <Route path="/403" element={<ForbiddenPage />} />
      <Route path="/404" element={<NotFoundPage />} />

      <Route element={<RequireAuth />}>
        <Route path="/files/:fileId" element={<FileLinkPage />} />
        <Route element={<AppShell />}>
          <Route path="/" element={<Navigate to="/notes" replace />} />
          <Route path="/notes" element={<NotesPage scope="mine" />} />
          <Route path="/notes/:noteId" element={<NotesPage scope="mine" />} />
          <Route path="/shared" element={<NotesPage scope="shared" />} />
          <Route path="/shared/:noteId" element={<NotesPage scope="shared" />} />
          <Route path="/notebooks/manage" element={<NotebookManagePage />} />
          <Route path="/graph" element={<GraphPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          {/* 临时恢复入口：H-13 恢复完成后删除此路由与页面。 */}
          <Route path="/recovery" element={<TemporaryRecoveryPage />} />

          <Route element={<RequireAdmin />}>
            <Route path="/admin" element={<Navigate to="/admin/users" replace />} />
            <Route path="/admin/users" element={<AdminUsersPage />} />
            <Route path="/admin/index" element={<AdminIndexPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/404" replace />} />
    </Routes>
  );
}
