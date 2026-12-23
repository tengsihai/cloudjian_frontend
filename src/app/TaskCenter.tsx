import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { Bell, Check } from 'lucide-react';
import { createPortal } from 'react-dom';
import { api } from '../lib/api';
import { ApiError } from '../lib/errors';
import { jobErrorMessage, jobFailedCount, jobFailedKeys, jobSuccessCount } from '../lib/jobs';
import type { Job } from '../lib/types';
import { JOB_TYPE_LABELS } from '../lib/jobLabels';
import { errorText, useToast } from './ToastContext';
import { useI18n } from './useI18n';
import { Button, Tooltip } from '../ui';
import { storageGet, storageRemove, storageSet } from '../lib/storage';

export interface TrackJobOptions {
  /** 任务类型；用于展示类型文案与 delete_user 404 语义。 */
  type?: string;
  /** 目标名称（笔记本名 / 笔记标题 / 用户名等）。 */
  target?: string;
  /** 受影响的笔记本路径（含子路径），供任务中只读遮罩/按钮禁用匹配。 */
  paths?: string[];
  /** 受影响的笔记 ID，供回收站行禁用等匹配。 */
  noteIds?: string[];
  /** 受影响的用户 ID（如 delete_user）。 */
  userUuid?: string;
  /** 任务到达终态（done / partial / failed）时调用；delete_user 成功 404 也按 done 调用。 */
  onFinish?: (job: Job) => void;
  /** 失败 / partial 重试：重新提交对应操作并返回新 job_id。 */
  retry?: () => Promise<string | null | undefined> | string | null | undefined;
}

export interface TrackedJob {
  jobId: string;
  type: string;
  target?: string;
  paths?: string[];
  noteIds?: string[];
  userUuid?: string;
  canRetry: boolean;
  status: Job['status'];
  progress: number;
  total: number;
  error?: Job['error'];
  result?: Record<string, unknown> | null;
  /** GET /jobs/{job_id} 失败时的错误文案；保留任务，不视作完成。 */
  pollError?: string | null;
  retrying?: boolean;
  retryError?: string | null;
  expanded?: boolean;
  createdAt: number;
}

interface TaskCenterValue {
  jobs: TrackedJob[];
  track: (jobId: string, options?: TrackJobOptions) => void;
  busy: boolean;
  resumeJob: (jobId: string) => void;
  retryJob: (jobId: string) => Promise<void>;
  clearAll: () => void;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  doneFlash: boolean;
  toggleExpanded: (jobId: string) => void;
}

const TaskCenterContext = createContext<TaskCenterValue | null>(null);
const ACTIVE_JOBS_KEY = 'cloudjian.tasks.active';

function taskStorageKey(scope: string): string {
  return `${ACTIVE_JOBS_KEY}:${encodeURIComponent(scope || 'default')}`;
}

interface PersistedTask {
  jobId: string;
  type: string;
  target?: string;
  paths?: string[];
  noteIds?: string[];
  userUuid?: string;
  progress: number;
  total: number;
  createdAt: number;
}

function loadPersistedTasks(storageKey: string): PersistedTask[] {
  const raw = storageGet(storageKey, 'session');
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is PersistedTask => {
      if (!item || typeof item !== 'object') return false;
      const record = item as Record<string, unknown>;
      return typeof record.jobId === 'string' && record.jobId.length > 0;
    });
  } catch {
    return [];
  }
}

function labelFor(type: string, t: (zh: string, vars?: Record<string, string | number>) => string): string {
  const key = JOB_TYPE_LABELS[type] ?? type;
  return key ? t(key) : '';
}

function persistedToTracked(item: PersistedTask): TrackedJob {
  return {
    jobId: item.jobId,
    type: item.type ?? '',
    target: item.target,
    paths: item.paths,
    noteIds: item.noteIds,
    userUuid: item.userUuid,
    canRetry: false,
    status: 'running',
    progress: item.progress ?? 0,
    total: item.total ?? 0,
    error: null,
    result: null,
    pollError: null,
    retrying: false,
    retryError: null,
    expanded: false,
    createdAt: item.createdAt ?? Date.now(),
  };
}

function taskAffectsPath(job: TrackedJob, path: string): boolean {
  if (!path || !job.paths?.length) return false;
  return job.paths.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

function taskAffectsNote(job: TrackedJob, noteId: string): boolean {
  return Boolean(noteId) && Boolean(job.noteIds?.includes(noteId));
}

export interface TaskBusyFilter {
  types?: string[];
  /** 笔记本路径；匹配任务 paths 中任一路径本身或其子路径。 */
  path?: string;
  noteId?: string;
  userUuid?: string;
}

/** 查询当前运行中且命中指定范围的任务（tag 用局部只读遮罩/禁用）。 */
export function useTaskBusy(filter: TaskBusyFilter): TrackedJob | null {
  const { jobs } = useTaskCenter();
  return (
    jobs.find((job) => {
      if (job.status !== 'running') return false;
      if (filter.types && !filter.types.includes(job.type)) return false;
      if (filter.path !== undefined && !taskAffectsPath(job, filter.path)) return false;
      if (filter.noteId !== undefined && !taskAffectsNote(job, filter.noteId)) return false;
      if (filter.userUuid !== undefined && job.userUuid !== filter.userUuid) return false;
      return true;
    }) ?? null
  );
}

export const NOTEBOOK_SCOPE_JOB_TYPES = ['move_dir', 'delete_dir'];
export const TRASH_JOB_TYPES = ['restore_dir', 'purge_note', 'purge_notes', 'purge_dir'];
export const EXPORT_JOB_TYPES = ['export_dir', 'export_pdf'];

export function TaskCenterProvider({ children, scope = 'default' }: { children: ReactNode; scope?: string }) {
  const storageKey = taskStorageKey(scope);
  const [jobs, setJobs] = useState<TrackedJob[]>(() => loadPersistedTasks(storageKey).map(persistedToTracked));
  const [open, setOpen] = useState(false);
  const [doneFlash, setDoneFlash] = useState(false);
  const { toast } = useToast();
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const timers = useRef<Map<string, number>>(new Map());
  const metaRef = useRef<Map<string, TrackJobOptions>>(new Map());
  const genRef = useRef<Map<string, number>>(new Map());
  const pollAttemptsRef = useRef<Map<string, number>>(new Map());
  const runningRef = useRef(false);
  runningRef.current = jobs.some((job) => job.status === 'running');
  const mountedRef = useRef(true);
  const doneTimer = useRef<number | null>(null);

  const clearTimer = (jobId: string) => {
    const existing = timers.current.get(jobId);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      timers.current.delete(jobId);
    }
  };

  const flashDone = useCallback(() => {
    if (!mountedRef.current) return;
    setDoneFlash(true);
    if (doneTimer.current !== null) window.clearTimeout(doneTimer.current);
    doneTimer.current = window.setTimeout(() => {
      doneTimer.current = null;
      if (mountedRef.current) setDoneFlash(false);
    }, 3500);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const timerMap = timers.current;
    const doneTimerRef = doneTimer;
    return () => {
      mountedRef.current = false;
      timerMap.forEach((id) => window.clearTimeout(id));
      timerMap.clear();
      if (doneTimerRef.current !== null) {
        window.clearTimeout(doneTimerRef.current);
        doneTimerRef.current = null;
      }
    };
  }, []);

  // 仅把运行中的任务写入 sessionStorage，刷新后恢复并继续轮询；终态任务不恢复。
  useEffect(() => {
    const active: PersistedTask[] = jobs
      .filter((job) => job.status === 'running')
      .map((job) => ({
        jobId: job.jobId,
        type: job.type,
        target: job.target,
        paths: job.paths,
        noteIds: job.noteIds,
        userUuid: job.userUuid,
        progress: job.progress,
        total: job.total,
        createdAt: job.createdAt,
      }));
    if (active.length === 0) storageRemove(storageKey, 'session');
    else storageSet(storageKey, JSON.stringify(active), 'session');
  }, [jobs, storageKey]);

  const tickRef = useRef<(jobId: string) => Promise<void>>(async () => undefined);

  const tick = useCallback(async (jobId: string) => {
    const gen = genRef.current.get(jobId) ?? 0;
    const meta = metaRef.current.get(jobId) ?? {};
    try {
      const job = await api.getJob(jobId);
      if (!mountedRef.current || (genRef.current.get(jobId) ?? 0) !== gen) return;
      setJobs((prev) =>
        prev.map((item) =>
          item.jobId === jobId
            ? {
                ...item,
                type: job.type || item.type,
                status: job.status,
                progress: job.progress ?? item.progress,
                total: job.total ?? item.total,
                error: job.error ?? null,
                result: job.result ?? null,
                pollError: null,
                retryError: null,
              }
            : item,
        ),
      );
      if (job.status === 'running') {
        clearTimer(jobId);
        // 渐进退避：首次 650ms，随后 1.3s、2.6s，最长 5s，避免长任务持续高频轮询。
        const attempt = (pollAttemptsRef.current.get(jobId) ?? 0) + 1;
        pollAttemptsRef.current.set(jobId, attempt);
        const delay = Math.min(650 * 2 ** (attempt - 1), 5000);
        timers.current.set(
          jobId,
          window.setTimeout(() => {
            void tickRef.current(jobId);
          }, delay),
        );
        return;
      }
      clearTimer(jobId);
      pollAttemptsRef.current.delete(jobId);
      const type = job.type || meta.type || '';
      const label = labelFor(type, tRef.current);
      if (job.status === 'done') {
        flashDone();
        toastRef.current(`${label}${tRef.current('已完成')}`);
      } else if (job.status === 'partial') {
        toastRef.current(
          tRef.current('{label}部分完成：成功 {ok} 项，失败 {failed} 项', {
            label,
            ok: jobSuccessCount(job),
            failed: jobFailedCount(job),
          }),
        );
      } else if (job.status === 'failed') {
        const reason = jobErrorMessage(job.error);
        toastRef.current(`${label}${tRef.current('失败')}${reason ? `：${reason}` : ''}`, 'error');
      }
      try {
        meta.onFinish?.(job);
      } catch {
        // 回调异常不影响任务中心记录终态。
      }
    } catch (err) {
      if (!mountedRef.current || (genRef.current.get(jobId) ?? 0) !== gen) return;
      const type = meta.type ?? '';
      // delete_user 成功完成后任务记录会被删除，GET 再查返回 404；按完成处理。
      if (err instanceof ApiError && err.status === 404 && type === 'delete_user') {
        clearTimer(jobId);
        pollAttemptsRef.current.delete(jobId);
        flashDone();
        setJobs((prev) =>
          prev.map((item) =>
            item.jobId === jobId
              ? {
                  ...item,
                  type: item.type || 'delete_user',
                  status: 'done',
                  progress: item.total || item.progress || 1,
                  total: item.total || 1,
                  error: null,
                  pollError: null,
                  retryError: null,
                }
              : item,
          ),
        );
        const label = labelFor('delete_user', tRef.current);
        toastRef.current(`${label}${tRef.current('已完成')}`);
        try {
          meta.onFinish?.({
            job_id: jobId,
            type: 'delete_user',
            status: 'done',
            progress: 1,
            total: 1,
            error: null,
            result: null,
          });
        } catch {
          // 同上。
        }
        return;
      }
      const msg = errorText(err);
      clearTimer(jobId);
      setJobs((prev) => prev.map((item) => (item.jobId === jobId ? { ...item, pollError: msg } : item)));
      toastRef.current(tRef.current('进度查询失败：{msg}', { msg }), 'error');
    }
  }, [flashDone]);

  tickRef.current = tick;

  // 恢复刷新前仍在运行的任务：补齐元数据并立即重新开始轮询。
  useEffect(() => {
    for (const item of loadPersistedTasks(storageKey)) {
      if (!metaRef.current.has(item.jobId)) {
        metaRef.current.set(item.jobId, {
          type: item.type,
          target: item.target,
          paths: item.paths,
          noteIds: item.noteIds,
          userUuid: item.userUuid,
        });
      }
      timers.current.set(
        item.jobId,
        window.setTimeout(() => {
          void tickRef.current(item.jobId);
        }, 0),
      );
    }
  }, [storageKey]);

  const track = useCallback((jobId: string, options: TrackJobOptions = {}) => {
    clearTimer(jobId);
    pollAttemptsRef.current.delete(jobId);
    genRef.current.set(jobId, (genRef.current.get(jobId) ?? 0) + 1);
    metaRef.current.set(jobId, options);
    const type = options.type ?? '';
    setJobs((prev) => [
      {
        jobId,
        type,
        target: options.target,
        paths: options.paths,
        noteIds: options.noteIds,
        userUuid: options.userUuid,
        canRetry: Boolean(options.retry),
        status: 'running',
        progress: 0,
        total: 0,
        error: null,
        result: null,
        pollError: null,
        retrying: false,
        retryError: null,
        expanded: false,
        createdAt: Date.now(),
      },
      ...prev.filter((job) => job.jobId !== jobId),
    ]);
    // 已有运行中的任务时不强制弹开面板，避免用户手动收起后被反复打断。
    if (!runningRef.current) setOpen(true);
    timers.current.set(
      jobId,
      window.setTimeout(() => {
        void tickRef.current(jobId);
      }, 450),
    );
  }, []);

  const resumeJob = useCallback((jobId: string) => {
    if (!metaRef.current.has(jobId)) return;
    clearTimer(jobId);
    pollAttemptsRef.current.delete(jobId);
    genRef.current.set(jobId, (genRef.current.get(jobId) ?? 0) + 1);
    setJobs((prev) => prev.map((item) => (item.jobId === jobId ? { ...item, pollError: null } : item)));
    timers.current.set(
      jobId,
      window.setTimeout(() => {
        void tickRef.current(jobId);
      }, 0),
    );
  }, []);

  const retryJob = useCallback(
    async (jobId: string) => {
      const meta = metaRef.current.get(jobId);
      if (!meta?.retry) return;
      setJobs((prev) => prev.map((item) => (item.jobId === jobId ? { ...item, retrying: true, retryError: null } : item)));
      try {
        const nextId = await meta.retry();
        if (!mountedRef.current) return;
        setJobs((prev) => prev.map((item) => (item.jobId === jobId ? { ...item, retrying: false } : item)));
        if (typeof nextId === 'string' && nextId) {
          track(nextId, { ...meta, retry: meta.retry });
        }
      } catch (err) {
        const msg = errorText(err);
        setJobs((prev) => prev.map((item) => (item.jobId === jobId ? { ...item, retrying: false, retryError: msg } : item)));
        toastRef.current(tRef.current('重试失败：{msg}', { msg }), 'error');
      }
    },
    [track],
  );

  const clearAll = useCallback(() => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current.clear();
    metaRef.current.clear();
    genRef.current.clear();
    pollAttemptsRef.current.clear();
    if (doneTimer.current !== null) {
      window.clearTimeout(doneTimer.current);
      doneTimer.current = null;
    }
    setDoneFlash(false);
    storageRemove(storageKey, 'session');
    setJobs([]);
  }, [storageKey]);

  const toggleExpanded = useCallback((jobId: string) => {
    setJobs((prev) => prev.map((item) => (item.jobId === jobId ? { ...item, expanded: !item.expanded } : item)));
  }, []);

  const runningCount = jobs.filter((job) => job.status === 'running').length;
  const busy = runningCount > 0;
  const value = useMemo<TaskCenterValue>(
    () => ({ jobs, track, busy, resumeJob, retryJob, clearAll, open, setOpen, doneFlash, toggleExpanded }),
    [jobs, track, busy, resumeJob, retryJob, clearAll, open, doneFlash, toggleExpanded],
  );

  return <TaskCenterContext.Provider value={value}>{children}</TaskCenterContext.Provider>;
}

/** 顶栏任务中心入口：铃铛按钮 + 锚定在下方的任务面板。 */
export function TaskCenterTrigger() {
  const { jobs, open, setOpen, doneFlash, clearAll, resumeJob, retryJob, toggleExpanded } = useTaskCenter();
  const { t } = useI18n();
  const anchorRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);
  const runningCount = jobs.filter((job) => job.status === 'running').length;

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const update = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPosition({
        top: rect.bottom + 20,
        right: Math.max(8, window.innerWidth - rect.right),
      });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, setOpen]);

  return (
    <div className="task-anchor" ref={anchorRef}>
      <Tooltip title={t('任务中心')} open={open ? false : undefined}>
        <button
          type="button"
          className="top-pref task-bell"
          aria-label={t('任务中心')}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <Bell size={17} strokeWidth={2} aria-hidden />
          {runningCount > 0 ? (
            <span className="task-bell-count" aria-hidden>
              {runningCount > 99 ? '99+' : runningCount}
            </span>
          ) : doneFlash ? (
            <span className="task-bell-done" aria-hidden>
              <Check size={12} strokeWidth={3} />
            </span>
          ) : null}
        </button>
      </Tooltip>
      {open &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            className="task-panel"
            role="dialog"
            aria-label={t('任务中心')}
            style={{ top: position.top, right: position.right }}
          >
            <div className="row" style={{ marginBottom: 6 }}>
              <b style={{ fontSize: 14 }}>{t('任务中心')}</b>
              <span className="sp" />
              <Button type="button" variant="ghost" size="sm" onClick={clearAll}>
                {t('清空记录')}
              </Button>
            </div>
            {jobs.length === 0 && <p className="muted caption">{t('暂无进行中的任务')}</p>}
            {jobs.map((job) => {
              const typeLabel = labelFor(job.type, t);
              const failedKeys = jobFailedKeys(job.error);
              const errorMessage = jobErrorMessage(job.error);
              const running = job.status === 'running';
              const pollFailed = Boolean(job.pollError);
              const failed = job.status === 'failed';
              const partial = job.status === 'partial';
              const pct = job.total > 0 ? Math.min(100, Math.round((job.progress / job.total) * 100)) : null;
              const badgeClass = pollFailed || failed ? 'bad' : partial ? 'warn' : running ? 'info' : 'ok';
              const badgeText = pollFailed
                ? t('查询失败')
                : running
                  ? t('进行中')
                  : failed
                    ? t('失败')
                    : partial
                      ? t('部分完成')
                      : t('已完成');
              return (
                <div className="task-card" key={job.jobId}>
                  <div className="row">
                    <span>{typeLabel || job.type || t('任务')}</span>
                    <span className="sp" />
                    <span className={`badge ${badgeClass}`}>{badgeText}</span>
                  </div>
                  {job.target && <div className="caption task-target">{job.target}</div>}
                  {running && (
                    <div style={{ marginTop: 8 }}>
                      <div className="progress">
                        <span style={{ width: pct !== null ? `${pct}%` : '30%' }} />
                      </div>
                      <div className="row caption" style={{ marginTop: 4 }}>
                        <span>{job.total > 0 ? `${job.progress} / ${job.total}` : t('准备中…')}</span>
                        <span className="sp" />
                        {pct !== null && <span>{pct}%</span>}
                      </div>
                    </div>
                  )}
                  {pollFailed && (
                    <p className="caption task-error">
                      {t('进度查询失败：{msg}', { msg: job.pollError ?? '' })}
                    </p>
                  )}
                  {partial && (
                    <>
                      <p className="caption" style={{ marginTop: 4 }}>
                        {t('成功 {ok} 项，失败 {failed} 项', {
                          ok: jobSuccessCount(job),
                          failed: jobFailedCount(job),
                        })}
                      </p>
                      {errorMessage && <p className="caption task-warn">{errorMessage}</p>}
                      {failedKeys.length > 0 && (
                        <div className="task-failed-keys">
                          <span className="caption">{t('失败项')}</span>
                          <ul>
                            {failedKeys.map((key) => (
                              <li key={key}>{key}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                  {failed && (
                    <p className="caption task-error">{errorMessage || t('任务执行失败')}</p>
                  )}
                  {job.retryError && <p className="caption task-error">{t('重试失败：{msg}', { msg: job.retryError })}</p>}
                  {job.expanded && (
                    <div className="task-detail caption">
                      <div>
                        {t('任务 ID')}: <code>{job.jobId}</code>
                      </div>
                      <div>
                        {t('任务类型')}: <code>{job.type || '—'}</code>
                      </div>
                      {job.result && (
                        <pre>{JSON.stringify(job.result, null, 2)}</pre>
                      )}
                    </div>
                  )}
                  <div className="row task-actions">
                    <Button type="button" variant="ghost" size="xs" onClick={() => toggleExpanded(job.jobId)}>
                      {job.expanded ? t('收起') : t('查看')}
                    </Button>
                    {pollFailed && (
                      <Button type="button" variant="secondary" size="xs" onClick={() => resumeJob(job.jobId)}>
                        {t('重试')}
                      </Button>
                    )}
                    {(failed || partial) && job.canRetry && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        disabled={job.retrying}
                        onClick={() => void retryJob(job.jobId)}
                      >
                        {job.retrying ? t('重试中…') : t('重试')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function useTaskCenter() {
  const value = useContext(TaskCenterContext);
  if (!value) throw new Error('useTaskCenter must be used inside TaskCenterProvider');
  return value;
}
