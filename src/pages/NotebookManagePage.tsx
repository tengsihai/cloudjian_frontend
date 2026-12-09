import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, CloudDownload, FileText, Notebook, Share2, Trash2 } from 'lucide-react';
import { Input } from 'vitrea-ui/form';
import { Button } from '../ui';
import { api } from '../lib/api';
import { downloadUrl, formatDateTime } from '../lib/format';
import type { DirItem, ShareItem, TrashItem } from '../lib/types';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { useTaskCenter } from '../app/TaskCenter';
import { errorText, useToast } from '../app/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { ConfirmDialog } from '../components/Overlays';
import { ShareDrawer } from '../features/note/ShareDrawer';

type Tab = 'info' | 'share' | 'export' | 'trash';

const ICON_PRESETS = ['📁', '📘', '📗', '📙', '🗂️', '📌', '⭐', '🧭', '💼', '🧪', '🎨', '🏷️'];

export function NotebookManagePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const { uiLang } = usePreferences();
  const { toast } = useToast();
  const { track } = useTaskCenter();
  const queryClient = useQueryClient();
  const path = params.get('path') ?? '';
  const [tab, setTab] = useState<Tab>('info');

  const dirs = useQuery({
    queryKey: ['dirs', 'mine', 'manage', ''],
    queryFn: () => api.getDirs({ scope: 'mine', path: '', depth: 3 }),
    enabled: !!path,
  });
  const dir: DirItem | null = useMemo(
    () => (dirs.data?.items ?? []).find((item) => item.type === 'dir' && item.path === path) ?? null,
    [dirs.data, path],
  );
  const name = dir?.name ?? path.split('/').pop() ?? '';
  const [draftName, setDraftName] = useState(name);
  const [icon, setIcon] = useState<string | null>(dir?.icon ?? null);
  const [saving, setSaving] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    setDraftName(name);
    setIcon(dir?.icon ?? null);
  }, [name, dir?.icon]);

  const shares = useQuery({
    queryKey: ['shares', 'manage', path],
    queryFn: () => api.getShares({ scope: 'outgoing', target_type: 'dir', page: 1, page_size: 50 }),
    enabled: tab === 'share',
  });
  const dirShares: ShareItem[] = (shares.data?.items ?? []).filter(
    (share) => share.target_type === 'dir' && share.target_dir === path,
  );

  const trash = useQuery({
    queryKey: ['trash', 'manage', path],
    queryFn: async () => {
      try {
        return await api.getTrash({ path, depth: 3 });
      } catch {
        return { items: [], total: 0 };
      }
    },
    enabled: tab === 'trash',
  });
  const trashItems = (trash.data?.items ?? []).filter(
    (item) => item.type === 'note' && (item.path === path || item.path.startsWith(`${path}/`)),
  );
  const [purgeTarget, setPurgeTarget] = useState<TrashItem | null>(null);
  const [busy, setBusy] = useState(false);

  function goBack() {
    navigate(`/notes?dir=${encodeURIComponent(path)}`);
  }

  function refreshAll() {
    void queryClient.invalidateQueries({ queryKey: ['dirs'] });
    void queryClient.invalidateQueries({ queryKey: ['notes'] });
    void queryClient.invalidateQueries({ queryKey: ['trash'] });
    void queryClient.invalidateQueries({ queryKey: ['shares'] });
  }

  async function saveInfo() {
    const nextName = draftName.trim();
    if (!nextName || /[\\/]/.test(nextName) || nextName.startsWith('.')) {
      toast(t('笔记本名不能为空，不能含 / 或 \\，也不能以 . 开头'), 'error');
      return;
    }
    if (nextName === name && (icon ?? null) === (dir?.icon ?? null)) {
      toast(t('没有需要保存的修改'));
      return;
    }
    setSaving(true);
    try {
      if ((icon ?? null) !== (dir?.icon ?? null)) {
        await api.updateDir({ path, icon });
      }
      if (nextName !== name) {
        const target = path.includes('/')
          ? `${path.slice(0, path.lastIndexOf('/'))}/${nextName}`
          : nextName;
        const { job_id } = await api.moveDir({ source_path: path, target_path: target, mode: 'rename' });
        track(job_id, t('正在重命名「{name}」…', { name }), () => {
          refreshAll();
          navigate(`/notebooks/manage?path=${encodeURIComponent(target)}`, { replace: true });
        });
      }
      refreshAll();
      toast(t('已保存'));
    } catch (err) {
      toast(t('保存失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function exportNotebook() {
    try {
      const result = await api.createExport({ category_path: path, recursive: true });
      if (result.job_id) {
        const jobId = result.job_id;
        track(jobId, t('正在导出「{name}」…', { name }), () => {
          void api
            .getExport(jobId)
            .then((done) => {
              if (done.download_url) downloadUrl(done.download_url);
            })
            .catch(() => undefined);
        });
        toast(t('已开始导出笔记本'));
      } else if (result.download_url) {
        downloadUrl(result.download_url);
      }
    } catch (err) {
      toast(t('导出失败：{msg}', { msg: errorText(err) }), 'error');
    }
  }

  async function restore(item: TrashItem) {
    setBusy(true);
    try {
      const { job_id } = await api.restoreTrash({ note_id: item.note_id ?? undefined });
      track(job_id, t('正在恢复…'), refreshAll);
      toast(t('已开始恢复'));
    } catch (err) {
      toast(t('恢复失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function purge(item: TrashItem) {
    setBusy(true);
    try {
      const { job_id } = await api.purgeTrash({ scope: 'note', note_id: item.note_id ?? undefined });
      track(job_id, t('正在彻底删除笔记…'), refreshAll);
      toast(t('已开始彻底删除'));
      setPurgeTarget(null);
    } catch (err) {
      toast(t('彻底删除失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  const navItems: Array<{ key: Tab; label: string; icon: ReactNode }> = [
    { key: 'info', label: t('笔记本信息'), icon: <Notebook size={15} /> },
    { key: 'share', label: t('共享权限'), icon: <Share2 size={15} /> },
    { key: 'export', label: t('导出迁移'), icon: <CloudDownload size={15} /> },
    { key: 'trash', label: t('回收站'), icon: <Trash2 size={15} /> },
  ];

  if (!path) return <EmptyState title={t('未选择笔记本')} hint={t('请从左侧笔记本菜单进入管理。')} />;

  return (
    <div className="notebook-manage">
      <aside className="manage-side">
        <button type="button" className="manage-back" onClick={goBack}>
          <ChevronLeft size={15} />
          <span className="manage-back-icon">{icon ?? <Notebook size={16} />}</span>
          <span className="manage-back-name">{draftName || name}</span>
        </button>
        <h1 className="manage-title">{t('笔记本管理')}</h1>
        <p className="manage-section">{t('设置')}</p>
        <nav className="manage-nav">
          {navItems.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className={`manage-nav-item${tab === entry.key ? ' on' : ''}`}
              onClick={() => setTab(entry.key)}
            >
              {entry.icon}
              <span>{entry.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <section className="manage-main">
        {tab === 'info' && (
          <div className="manage-card">
            <h2>{t('笔记本信息')}</h2>
            <p className="caption">{t('修改笔记本的图标与名称。')}</p>
            <label className="label">{t('图标')}</label>
            <div className="icon-picker">
              <button
                type="button"
                className={`icon-choice${icon ? '' : ' on'}`}
                onClick={() => setIcon(null)}
                aria-label={t('默认图标')}
              >
                <Notebook size={18} />
              </button>
              {ICON_PRESETS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`icon-choice${icon === value ? ' on' : ''}`}
                  onClick={() => setIcon(value)}
                  aria-label={value}
                >
                  {value}
                </button>
              ))}
            </div>
            <label className="label" htmlFor="notebook-name">{t('名称')}</label>
            <Input
              id="notebook-name"
              className="setting-input w-full"
              value={draftName}
              maxLength={64}
              onChange={(event) => setDraftName(event.target.value)}
            />
            <div className="manage-actions">
              <Button type="button" variant="primary" disabled={saving} onClick={() => void saveInfo()}>
                {saving ? t('保存中…') : t('保存')}
              </Button>
            </div>
          </div>
        )}

        {tab === 'share' && (
          <div className="manage-card">
            <h2>{t('共享权限')}</h2>
            <p className="caption">{t('共享后成员可在「共享给我」中访问整个笔记本。')}</p>
            <div className="manage-actions">
              <Button type="button" variant="primary" onClick={() => setShareOpen(true)}>
                {t('设置共享')}
              </Button>
            </div>
            {dirShares.length === 0 ? (
              <EmptyState title={t('尚未共享')} hint={t('设置共享后，成员会出现在这里。')} />
            ) : (
              <ul className="manage-list">
                {dirShares.map((share) => (
                  <li key={share.share_id}>
                    <span>{share.grantee_name || share.grantee_uuid}</span>
                    <span className="caption">{share.level === 'edit' ? t('可编辑') : t('只读')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'export' && (
          <div className="manage-card">
            <h2>{t('导出迁移')}</h2>
            <p className="caption">{t('把整个笔记本导出为 ZIP，包含正文与图片。')}</p>
            <div className="manage-actions">
              <button type="button" className="btn primary" onClick={() => void exportNotebook()}>
                <CloudDownload size={15} />
                {t('导出整个笔记本')}
              </button>
            </div>
          </div>
        )}

        {tab === 'trash' && (
          <div className="manage-card">
            <h2>{t('回收站')}</h2>
            <p className="caption">{t('这里只显示本笔记本删除的笔记，保留 14 天。')}</p>
            {trashItems.length === 0 ? (
              <EmptyState title={t('回收站是空的')} hint={t('删除的笔记会在这里保留 14 天。')} />
            ) : (
              <ul className="manage-list manage-trash">
                {trashItems.map((item) => (
                  <li key={item.path}>
                    <span className="manage-trash-name"><FileText size={15} />{item.name.replace(/\.md$/, '')}</span>
                    <span className="caption">{formatDateTime(item.deleted_at, uiLang)}</span>
                    <span className="manage-trash-actions">
                      <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void restore(item)}>
                        {t('恢复')}
                      </Button>
                      <Button type="button" variant="danger" size="sm" disabled={busy} onClick={() => setPurgeTarget(item)}>
                        {t('彻底删除')}
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <ShareDrawer
        open={shareOpen}
        target={{ type: 'dir', dir: path, title: name }}
        onClose={() => {
          setShareOpen(false);
          void shares.refetch();
        }}
      />
      <ConfirmDialog
        open={!!purgeTarget}
        title={t('彻底删除')}
        body={purgeTarget ? t('「{name}」会被物理删除，无法恢复。', { name: purgeTarget.name }) : ''}
        confirmText={t('彻底删除')}
        busy={busy}
        onClose={() => setPurgeTarget(null)}
        onConfirm={() => purgeTarget && void purge(purgeTarget)}
      />
    </div>
  );
}
