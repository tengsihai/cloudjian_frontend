import { ApiError } from './errors';
import type { Job } from './types';

/** 任务错误可能是对象 `{code,message,failed_keys}` 或历史字符串；统一取出可展示文案。 */
export function jobErrorMessage(error: Job['error'] | undefined): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  return error.message || error.code || '';
}

export function jobFailedKeys(error: Job['error'] | undefined): string[] {
  if (!error || typeof error === 'string') return [];
  return Array.isArray(error.failed_keys) ? error.failed_keys.filter((key): key is string => typeof key === 'string') : [];
}

/** partial 失败项数量；`error.failed_keys` 最多 200 项，同时参考 result.failed。 */
export function jobFailedCount(job: Pick<Job, 'error' | 'result'>): number {
  const keys = jobFailedKeys(job.error).length;
  const resultFailed = typeof job.result?.failed === 'number' ? job.result.failed : 0;
  return Math.max(keys, resultFailed);
}

/** partial 成功条数；rebuild_index 的 total 是笔记数而不是用户数，按 result.users_done 计算。 */
export function jobSuccessCount(job: Pick<Job, 'type' | 'progress' | 'total' | 'error' | 'result'>): number {
  const failed = jobFailedCount(job);
  if (job.type === 'rebuild_index') {
    const usersDone = typeof job.result?.users_done === 'number' ? job.result.users_done : null;
    if (usersDone !== null) return Math.max(0, usersDone - failed);
  }
  const total = Math.max(job.total || 0, job.progress || 0);
  return Math.max(0, total - failed);
}

/** 任务冲突 / 资源忙（HTTP 409）。 */
export function isJobConflictError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409;
}
