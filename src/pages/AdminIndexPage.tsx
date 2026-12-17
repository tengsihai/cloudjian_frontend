import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Button } from '../ui';
import { useAuth } from '../app/AuthContext';
import { useTaskBusy, useTaskCenter } from '../app/TaskCenter';
import { useI18n } from '../app/useI18n';
import { errorText, useToast } from '../app/ToastContext';
import { isJobConflictError } from '../lib/jobs';
import { TaskInlineProgress } from '../components/TaskBusyOverlay';

export function AdminIndexPage() {
  const { session } = useAuth();
  const { track } = useTaskCenter();
  const queryClient = useQueryClient();
  const runningRebuild = useTaskBusy({ types: ['rebuild_index'] });
  const { toast } = useToast();
  const { t } = useI18n();
  const [scope, setScope] = useState<'all' | 'user'>('all');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (runningRebuild) return;
    const payload = scope === 'user' && session ? { user_uuid: session.user.user_uuid } : {};
    setBusy(true);
    try {
      const { job_id } = await api.rebuildIndex(payload);
      track(job_id, {
        type: 'rebuild_index',
        target: scope === 'user' && session ? session.user.username : undefined,
        onFinish: () => {
          void queryClient.invalidateQueries({ queryKey: ['notes'] });
          void queryClient.invalidateQueries({ queryKey: ['dirs'] });
          void queryClient.invalidateQueries({ queryKey: ['graph'] });
          void queryClient.invalidateQueries({ queryKey: ['search'] });
        },
        retry: async () => {
          const retried = await api.rebuildIndex(payload);
          return retried.job_id;
        },
      });
      toast(t('重建索引任务已提交，可在任务中心查看进度'));
    } catch (err) {
      if (isJobConflictError(err)) {
        toast(t('已有重建任务进行中，请稍后再试'), 'error');
      } else {
        toast(t('提交失败：{msg}', { msg: errorText(err) }), 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-page" style={{ maxWidth: 800 }}>
      <div className="page-head">
        <div>
          <h1>{t('索引重建')}</h1>
          <p>{t('从正文重新生成列表、搜索、引用等辅助索引，不修改笔记正文。')}</p>
        </div>
        <span className="sp" />
        <Button
          type="button"
          variant="primary"
          disabled={busy || Boolean(runningRebuild)}
          onClick={() => void submit()}
        >
          {runningRebuild ? t('重建中…') : busy ? t('提交中…') : t('开始重建')}
        </Button>
      </div>

      {runningRebuild && <TaskInlineProgress job={runningRebuild} />}

      <div className="banner index-banner" style={{ borderRadius: 'var(--r-sm)', border: 0, marginBottom: 14 }}>
        <p>{t('只重建辅助索引（笔记表项、搜索段、_refs.msgpack 等），绝不修改正文。')}</p>
        <p>{t('同一管理员同一时刻只允许一个重建任务；已有任务时提交会返回 409。')}</p>
      </div>

      <div className="card">
        <div className="card-title">{t('重建范围')}</div>
        <p className="caption" style={{ marginBottom: 12 }}>{t('全量适用于索引大面积损坏；单用户用于局部修复。')}</p>
        <div className="row" style={{ gap: 22 }}>
          <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
            <input type="radio" name="scope" checked={scope === 'all'} onChange={() => setScope('all')} />
            {t('全量（所有用户）')}
          </label>
          <label className="row" style={{ gap: 6, cursor: 'pointer' }}>
            <input type="radio" name="scope" checked={scope === 'user'} onChange={() => setScope('user')} />
            {t('仅当前用户（{name}）', { name: session?.user.username ?? '' })}
          </label>
        </div>
      </div>

      <div className="card">
        <div className="card-title">{t('执行说明')}</div>
        <ul className="caption" style={{ paddingLeft: 18, lineHeight: 1.9 }}>
          <li>{t('任务在后台分批执行，进度在右下角任务中心查看。')}</li>
          <li>{t('重建期间可以正常读写笔记；重建结果是权威全量。')}</li>
          <li>{t('完成后刷新列表与搜索即可，正文与历史版本不变。')}</li>
        </ul>
      </div>
    </div>
  );
}
