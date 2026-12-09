import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, FileText, Folder, Search } from 'lucide-react';
import { Input } from 'vitrea-ui/form';
import { Button } from '../ui';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { TrashItem } from '../lib/types';
import { usePreferences } from '../app/PreferencesContext';
import { useI18n } from '../app/useI18n';
import { useTaskCenter } from '../app/TaskCenter';
import { errorText, useToast } from '../app/ToastContext';
import { EmptyState } from '../components/EmptyState';
import { ConfirmDialog } from '../components/Overlays';

const CONFIRM_WORD = { 'zh-CN': '清空', en: 'CLEAR', ja: '空にする' } as const;

type SortKey = 'name' | 'deleted_at';

export function TrashPage() {
  const [search] = useSearchParams();
  const currentPath = search.get('path') ?? '';
  const { uiLang } = usePreferences();
  const { t } = useI18n();
  const { toast } = useToast();
  const { track } = useTaskCenter();
  const queryClient = useQueryClient();
  const trash = useQuery({
    queryKey: ['trash', 'list', currentPath],
    queryFn: () => api.getTrash({ path: currentPath, depth: 3 }),
  });
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' } | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<TrashItem | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const items = useMemo(() => {
    const all = trash.data?.items ?? [];
    const scoped = currentPath
      ? all.filter((item) => item.path === currentPath || item.path.startsWith(`${currentPath}/`))
      : all;
    const keyword = query.trim().toLocaleLowerCase();
    const filtered = keyword
      ? scoped.filter(
          (item) =>
            item.name.toLocaleLowerCase().includes(keyword) ||
            item.path.toLocaleLowerCase().includes(keyword),
        )
      : scoped;
    if (!sort) return filtered;
    const direction = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sort.key === 'deleted_at') return (a.deleted_at - b.deleted_at) * direction;
      return a.name.localeCompare(b.name, uiLang) * direction;
    });
  }, [trash.data, currentPath, query, sort, uiLang]);

  function cycleSort(key: SortKey) {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  }

  function sortMark(key: SortKey) {
    if (sort?.key !== key) return '↕';
    return sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />;
  }

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['trash'] });
    void queryClient.invalidateQueries({ queryKey: ['notes'] });
    void queryClient.invalidateQueries({ queryKey: ['dirs'] });
    void queryClient.invalidateQueries({ queryKey: ['shares'] });
  }

  async function restore(item: TrashItem) {
    setBusy(true);
    try {
      const { job_id } = await api.restoreTrash(
        item.type === 'note' ? { note_id: item.note_id ?? undefined } : { path: item.path },
      );
      track(job_id, t('正在恢复…'), refresh);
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
      const { job_id } = await api.purgeTrash(
        item.type === 'note'
          ? { scope: 'note', note_id: item.note_id ?? undefined }
          : { scope: 'dir', path: item.path },
      );
      track(job_id, item.type === 'note' ? t('正在彻底删除笔记…') : t('正在彻底删除笔记本…'), refresh);
      toast(t('已开始彻底删除'));
      setPurgeTarget(null);
    } catch (err) {
      toast(t('彻底删除失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function clearAll() {
    setBusy(true);
    try {
      const { job_id } = await api.purgeTrash({ scope: 'all' });
      track(job_id, t('正在清空回收站…'), refresh);
      toast(t('已开始清空回收站'));
      setClearOpen(false);
      setTyped('');
    } catch (err) {
      toast(t('清空失败：{msg}', { msg: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="workbench">
      <section className="list-pane" style={{ borderRight: 0 }}>
        <div className="list-head">
          <div className="row">
            <h2>{t('回收站')}</h2>
            <span className="sp" />
            <Button type="button" variant="danger" size="sm" onClick={() => setClearOpen(true)} disabled={!(trash.data?.items.length) || busy}>
              {t('清空回收站')}
            </Button>
          </div>
          <div className="list-tools">
            <label className="trash-search">
              <Search size={15} />
              <Input
                className="flex-1 border-0 bg-transparent"
                value={query}
                placeholder={t('搜索回收站')}
                aria-label={t('搜索回收站')}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <span className="sp" />
            <span className="caption">{t('内容保留 14 天，到期自动清理。')}</span>
          </div>
        </div>

        <div className="trash-table" role="table" aria-label={t('回收站')}>
          <div className="trash-table-row trash-table-head" role="row">
            <button type="button" className="trash-sort" onClick={() => cycleSort('name')} aria-label={t('按名称排序')}>
              {t('名称')} <span className="sort-mark">{sortMark('name')}</span>
            </button>
            <span role="columnheader">{t('操作者')}</span>
            <button type="button" className="trash-sort" onClick={() => cycleSort('deleted_at')} aria-label={t('按删除时间排序')}>
              {t('删除时间')} <span className="sort-mark">{sortMark('deleted_at')}</span>
            </button>
            <span role="columnheader">{t('操作')}</span>
          </div>
          {trash.isLoading && <div className="skeleton" style={{ height: 48, margin: 12 }} />}
          {!trash.isLoading &&
            items.map((item) => (
              <div className="trash-table-row" role="row" key={item.path}>
                <div className="trash-name" role="cell" title={item.path}>
                  {item.type === 'dir' ? <Folder size={15} /> : <FileText size={15} />}
                  <span>{item.name.replace(/\.md$/, '')}</span>
                </div>
                <span role="cell" className="caption">{item.operator_name || '—'}</span>
                <span role="cell" className="caption">{formatDateTime(item.deleted_at, uiLang)}</span>
                <div className="trash-actions" role="cell">
                  <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void restore(item)}>
                    {t('恢复')}
                  </Button>
                  <Button type="button" variant="danger" size="sm" disabled={busy} onClick={() => setPurgeTarget(item)}>
                    {t('彻底删除')}
                  </Button>
                </div>
              </div>
            ))}
          {!trash.isLoading && items.length === 0 && (
            <EmptyState
              title={query ? t('没有匹配的回收站内容') : t('回收站是空的')}
              hint={t('删除的笔记会在这里保留 14 天。')}
            />
          )}
        </div>
      </section>

      <ConfirmDialog
        open={!!purgeTarget}
        title={t('彻底删除')}
        body={
          purgeTarget
            ? t('「{name}」及其内容会被物理删除，无法恢复。{extra}', {
                name: purgeTarget.name,
                extra: purgeTarget.type === 'dir' ? t('笔记本下的所有笔记和图片会一并删除。') : '',
              })
            : ''
        }
        confirmText={t('彻底删除')}
        busy={busy}
        onClose={() => setPurgeTarget(null)}
        onConfirm={() => purgeTarget && void purge(purgeTarget)}
      />
      <ConfirmDialog
        open={clearOpen}
        title={t('清空回收站')}
        body={t('回收站中的所有内容会被物理删除，无法恢复。请输入确认词继续。')}
        confirmText={t('清空回收站')}
        busy={busy}
        requireText={CONFIRM_WORD[uiLang]}
        typed={typed}
        onTyped={setTyped}
        onClose={() => {
          setClearOpen(false);
          setTyped('');
        }}
        onConfirm={() => void clearAll()}
      />
    </div>
  );
}
