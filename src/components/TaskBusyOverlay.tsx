import { Lock } from 'lucide-react';
import type { TrackedJob } from '../app/TaskCenter';
import { JOB_TYPE_LABELS } from '../lib/jobLabels';
import { useI18n } from '../app/useI18n';

/** 任务进行中受影响区域的局部只读遮罩：展示进度，不锁整页、不拦截阅读滚动。 */
export function TaskBusyOverlay({ job, message }: { job: TrackedJob; message: string }) {
  const { t } = useI18n();
  const pct = job.total > 0 ? Math.min(100, Math.round((job.progress / job.total) * 100)) : null;
  return (
    <div className="task-lock-overlay" role="status" aria-live="polite">
      <div className="task-lock-card">
        <Lock size={14} aria-hidden />
        <span className="task-lock-text">{message}</span>
        <span className="sp" />
        <span className="caption">{job.total > 0 ? `${job.progress} / ${job.total}` : t('准备中…')}</span>
      </div>
      {pct !== null && (
        <div className="progress task-lock-progress">
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

/** 区域内联任务进度条（如回收站任务、索引重建进行中提示）。 */
export function TaskInlineProgress({ job }: { job: TrackedJob }) {
  const { t } = useI18n();
  const pct = job.total > 0 ? Math.min(100, Math.round((job.progress / job.total) * 100)) : null;
  return (
    <div className="task-inline-progress" role="status" aria-live="polite">
      <span className="task-inline-label">{t(JOB_TYPE_LABELS[job.type] ?? job.type)}</span>
      <span className="sp" />
      <span className="caption">
        {job.total > 0 ? `${job.progress} / ${job.total}${pct !== null ? ` · ${pct}%` : ''}` : t('准备中…')}
      </span>
      <div className="progress">
        <span style={{ width: pct !== null ? `${pct}%` : '30%' }} />
      </div>
    </div>
  );
}
