import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import type { Job } from '../lib/types';
import { useToast } from './ToastContext';
import { useI18n } from './useI18n';
import { Button, Tooltip } from '../ui';

export interface TrackedJob {
  jobId: string;
  label: string;
  status: Job['status'];
  progress: number;
  total: number;
  error?: string | null;
}

interface TaskCenterValue {
  jobs: TrackedJob[];
  track: (jobId: string, label: string, onDone?: () => void) => void;
  busy: boolean;
}

const TaskCenterContext = createContext<TaskCenterValue | null>(null);

export function TaskCenterProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<TrackedJob[]>([]);
  const [open, setOpen] = useState(false);
  const { toast } = useToast();
  const { t } = useI18n();
  const timers = useRef<Map<string, number>>(new Map());

  const track = useCallback(
    (jobId: string, label: string, onDone?: () => void) => {
      setJobs((prev) => [
        { jobId, label, status: 'running', progress: 0, total: 0 },
        ...prev.filter((job) => job.jobId !== jobId),
      ]);
      setOpen(true);

      const started = Date.now();
      const tick = async () => {
        try {
          const job = await api.getJob(jobId);
          setJobs((prev) =>
            prev.map((item) =>
              item.jobId === jobId
                ? {
                    ...item,
                    status: job.status,
                    progress: job.progress,
                    total: job.total,
                    error: job.error,
                  }
                : item,
            ),
          );
          if (job.status === 'running' && Date.now() - started < 30_000) {
            timers.current.set(jobId, window.setTimeout(tick, 650));
            return;
          }
          if (job.status === 'done' || job.status === 'partial') {
            toast(`${label}${t('已完成')}`);
          }
          if (job.status === 'failed') {
            toast(`${label}${t('失败')}${job.error ? `：${job.error}` : ''}`, 'error');
          }
          onDone?.();
        } catch {
          setJobs((prev) =>
            prev.map((item) => (item.jobId === jobId ? { ...item, status: 'done', progress: 1, total: 1 } : item)),
          );
          onDone?.();
        }
      };
      timers.current.set(jobId, window.setTimeout(tick, 450));
    },
    [toast, t],
  );

  const value = useMemo<TaskCenterValue>(
    () => ({
      jobs,
      track,
      busy: jobs.some((job) => job.status === 'running'),
    }),
    [jobs, track],
  );

  return (
    <TaskCenterContext.Provider value={value}>
      {children}
      <Tooltip title={t('任务中心')}>
        <button
          type="button"
          className="task-fab"
          aria-label={t('任务中心')}
          onClick={() => setOpen((prev) => !prev)}
        >
          <span aria-hidden>⧗</span>
          {jobs.some((job) => job.status === 'running') && <span className="dot" />}
        </button>
      </Tooltip>
      {open && (
        <div className="task-panel">
          <div className="row" style={{ marginBottom: 6 }}>
            <b style={{ fontSize: 14 }}>{t('任务中心')}</b>
            <span className="sp" />
            <Button type="button" variant="ghost" size="sm" onClick={() => setJobs([])}>
              {t('清空记录')}
            </Button>
          </div>
          {jobs.length === 0 && <p className="muted caption">{t('暂无进行中的任务')}</p>}
          {jobs.map((job) => (
            <div className="task-card" key={job.jobId}>
              <div className="row">
                <span>{job.label}</span>
                <span className="sp" />
                <span className={`badge ${job.status === 'failed' ? 'bad' : job.status === 'running' ? 'info' : 'ok'}`}>
                  {job.status === 'running' ? t('进行中') : job.status === 'failed' ? t('失败') : job.status === 'partial' ? t('部分完成') : t('已完成')}
                </span>
              </div>
              {job.status === 'running' && job.total > 0 && (
                <div className="progress" style={{ marginTop: 8 }}>
                  <span style={{ width: `${Math.min(100, Math.round((job.progress / job.total) * 100))}%` }} />
                </div>
              )}
              {job.error && <p className="caption" style={{ color: 'var(--danger)', marginTop: 4 }}>{job.error}</p>}
            </div>
          ))}
        </div>
      )}
    </TaskCenterContext.Provider>
  );
}

export function useTaskCenter() {
  const value = useContext(TaskCenterContext);
  if (!value) throw new Error('useTaskCenter must be used inside TaskCenterProvider');
  return value;
}
