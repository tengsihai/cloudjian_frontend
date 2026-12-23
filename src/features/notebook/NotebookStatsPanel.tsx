import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { throwIfAborted } from '../../lib/http';
import type { ApiOptions } from '../../lib/types';
import { usePreferences } from '../../app/PreferencesContext';
import { useI18n } from '../../app/useI18n';
import { errorText } from '../../app/ToastContext';
import { Button } from '../../ui';

/** 逐层拉取当前笔记本下的所有子笔记本路径（接口单层校验 path，按层展开）。 */
async function collectSubnotebooks(root: string, options?: ApiOptions): Promise<string[]> {
  const seen = new Set<string>([root]);
  const paths: string[] = [];
  let frontier = [root];
  const concurrency = 4;
  while (frontier.length) {
    const next: string[] = [];
    for (let start = 0; start < frontier.length; start += concurrency) {
      throwIfAborted(options?.signal);
      const batch = frontier.slice(start, start + concurrency);
      const pages = await Promise.all(
        batch.map((parent) => api.getDirs({ scope: 'mine', path: parent, depth: 1 }, options)),
      );
      for (const page of pages) {
        for (const item of page.items) {
          if (item.type !== 'dir' || seen.has(item.path)) continue;
          seen.add(item.path);
          paths.push(item.path);
          next.push(item.path);
        }
      }
    }
    frontier = next;
  }
  return paths;
}

/** 笔记本管理 · 统计：复用图谱与目录接口，汇总本笔记本及子笔记本的概况。 */
export function NotebookStatsPanel({ path }: { path: string }) {
  const { t } = useI18n();
  const { uiLang } = usePreferences();

  const graph = useQuery({
    queryKey: ['graph'],
    queryFn: ({ signal }) => api.getGraph({ signal }),
    enabled: !!path,
  });
  const subnotebooks = useQuery({
    queryKey: ['dirs', 'stats', path],
    queryFn: ({ signal }) => collectSubnotebooks(path, { signal }),
    enabled: !!path,
  });

  const notes = (graph.data?.notes ?? []).filter(
    (note) => note.category_path === path || note.category_path.startsWith(`${path}/`),
  );
  const tagCount = new Set(notes.flatMap((note) => note.tags)).size;
  const linkCount = notes.reduce((sum, note) => sum + note.links.length, 0);
  const fileCount = new Set(notes.flatMap((note) => note.files)).size;
  const lastUpdated = notes.reduce((latest, note) => Math.max(latest, note.updated_at ?? 0), 0);

  const loading = graph.isLoading || subnotebooks.isLoading;
  const failed = graph.isError || subnotebooks.isError;
  const error = graph.error ?? subnotebooks.error;

  const stats: Array<{ label: string; value: string }> = [
    { label: t('笔记数'), value: String(notes.length) },
    { label: t('子笔记本数'), value: String(subnotebooks.data?.length ?? 0) },
    { label: t('标签数'), value: String(tagCount) },
    { label: t('双链引用'), value: String(linkCount) },
    { label: t('附件引用'), value: String(fileCount) },
    {
      label: t('最近更新'),
      value: lastUpdated ? formatDateTime(lastUpdated, uiLang) : '—',
    },
  ];

  function retry() {
    if (graph.isError) void graph.refetch();
    if (subnotebooks.isError) void subnotebooks.refetch();
  }

  return (
    <div className="manage-card manage-card-wide">
      <h2>{t('统计')}</h2>
      <p className="caption">{t('统计本笔记本及子笔记本内的笔记概况。')}</p>
      {loading ? (
        <div className="manage-stats-grid" aria-hidden="true">
          {stats.map((item) => (
            <div key={item.label} className="skeleton manage-stat-skeleton" />
          ))}
        </div>
      ) : failed ? (
        <div className="banner manage-stats-error">
          <span>
            {t('加载失败')}：{errorText(error)}
          </span>
          <Button type="button" variant="secondary" size="sm" onClick={retry}>
            <RefreshCw size={14} />
            {t('重试')}
          </Button>
        </div>
      ) : (
        <div className="manage-stats-grid">
          {stats.map((item) => (
            <div key={item.label} className="manage-stat">
              <span className="caption">{item.label}</span>
              <strong>{item.value}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
