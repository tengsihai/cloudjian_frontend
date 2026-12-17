import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../ui';
import { Input } from 'vitrea-ui/form';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { useTaskCenter } from '../app/TaskCenter';
import { errorText, useToast } from '../app/ToastContext';
import { EmptyState } from '../components/EmptyState';

// 临时入口：用于恢复 H-13 索引重建后误标为 trashed 的笔记本（POST /dirs/restore scope=dir）。
// 用户恢复完成后删除本页、/recovery 路由与左侧导航入口。
export function TemporaryRecoveryPage() {
  const { t } = useI18n();
  const { uiLang } = usePreferences();
  const { toast } = useToast();
  const { track } = useTaskCenter();
  const queryClient = useQueryClient();
  const [pathInput, setPathInput] = useState('');
  const [busyPath, setBusyPath] = useState<string | null>(null);

  const trash = useQuery({
    queryKey: ['trash', 'temporary-recovery'],
    queryFn: () => api.getTrash({ depth: 3 }),
  });
  const dirs = useQuery({
    queryKey: ['dirs', 'temporary-recovery'],
    queryFn: () => api.getDirs({ scope: 'mine', path: '', depth: 3 }),
  });

  const activePaths = useMemo(
    () => new Set((dirs.data?.items ?? []).filter((item) => item.type === 'dir').map((item) => item.path)),
    [dirs.data],
  );
  const candidates = useMemo(
    () =>
      (trash.data?.items ?? []).filter(
        (item) => item.type === 'dir' && !activePaths.has(item.path),
      ),
    [trash.data, activePaths],
  );

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ['dirs'] });
    void queryClient.invalidateQueries({ queryKey: ['notes'] });
    void queryClient.invalidateQueries({ queryKey: ['trash'] });
    void queryClient.invalidateQueries({ queryKey: ['shares'] });
    void queryClient.invalidateQueries({ queryKey: ['graph'] });
  }

  async function restore(path: string, label: string) {
    const target = path.trim();
    if (!target || busyPath) return;
    setBusyPath(target);
    try {
      const { job_id } = await api.restoreTrash({ path: target });
      toast(t('已提交恢复任务'));
      setPathInput('');
      track(job_id, t('正在恢复「{name}」…', { name: label || target }), () => {
        invalidate();
        void trash.refetch();
        void dirs.refetch();
      });
    } catch (err) {
      toast(t('恢复失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusyPath(null);
    }
  }

  const fetching = trash.isFetching || dirs.isFetching;

  return (
    <div className="settings-page">
      <div className="page-head" style={{ alignItems: 'center' }}>
        <div>
          <h1>{t('恢复笔记本（临时）')}</h1>
          <p>{t('仅用于恢复因索引重建问题被误标为回收站的笔记本；恢复完成后会移除此入口。')}</p>
        </div>
        <span className="sp" />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={fetching}
          onClick={() => {
            void trash.refetch();
            void dirs.refetch();
          }}
        >
          {fetching ? t('加载中…') : t('刷新列表')}
        </Button>
      </div>

      <div className="banner" style={{ margin: '0 0 16px', borderRadius: 'var(--r-sm)', border: 0 }}>
        <span>
          {t('恢复会同时恢复该笔记本此前删除进回收站的笔记；同一账号同一时间只能执行一个恢复任务，若提示任务进行中请等待后再试。')}
        </span>
      </div>

      <section className="settings-group">
        <h2>{t('回收站中的目录项')}</h2>
        <div className="settings-card">
          <p className="caption" style={{ margin: 0, padding: '12px 16px 0' }}>
            {t('只列出 GET /trash 中的目录项，并排除当前仍存在的笔记本；若受损笔记本未出现，请在下方输入完整路径。')}
          </p>
          {trash.isLoading || dirs.isLoading ? (
            <div className="skeleton" style={{ height: 48, margin: 12 }} />
          ) : trash.isError ? (
            <p className="caption" style={{ margin: 0, padding: '14px 16px', color: 'var(--danger)' }}>
              {t('加载失败：{msg}', { msg: errorText(trash.error) })}
            </p>
          ) : candidates.length === 0 ? (
            <EmptyState
              title={t('暂无可恢复的目录项')}
              hint={t('可以点击右上角刷新列表，或在下方按路径恢复。')}
            />
          ) : (
            candidates.map((item) => (
              <div className="setting-row" key={`${item.path}:${item.deleted_at}`}>
                <div className="setting-label">
                  <span>{item.path}</span>
                  <small>
                    {t('删除时间：{time} · 剩余 {days} 天', {
                      time: formatDateTime(item.deleted_at, uiLang),
                      days: item.days_left,
                    })}
                  </small>
                </div>
                <div className="setting-control">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={!!busyPath}
                    onClick={() => void restore(item.path, item.name)}
                  >
                    {busyPath === item.path ? t('恢复中…') : t('恢复')}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="settings-group" style={{ marginTop: 22 }}>
        <h2>{t('按路径恢复')}</h2>
        <div className="settings-card">
          <div className="setting-row">
            <div className="setting-label">
              <span>{t('笔记本路径')}</span>
              <small>{t('输入要恢复的笔记本完整路径，例如「工作/项目」。')}</small>
            </div>
            <div className="setting-control">
              <Input
                className="setting-input"
                style={{ width: 240 }}
                value={pathInput}
                placeholder={t('完整路径')}
                aria-label={t('笔记本路径')}
                onChange={(event) => setPathInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void restore(pathInput, pathInput);
                }}
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={!!busyPath || !pathInput.trim()}
                onClick={() => void restore(pathInput, pathInput)}
              >
                {busyPath === pathInput.trim() && pathInput.trim() ? t('恢复中…') : t('恢复')}
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
