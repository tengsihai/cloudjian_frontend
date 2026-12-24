import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { useI18n } from './useI18n';
import { useToast } from './ToastContext';
import {
  PENDING_NOTE_DELETES_STORAGE_KEY,
  listPendingNoteDeletes,
  subscribePendingNoteDeletes,
} from '../lib/noteDeleteQueue';
import { flushPendingNoteDeletes, subscribeNoteDeleteResults } from '../lib/noteDeleteSync';

const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 60_000;

/** 在 AppShell 挂载：重放本地待同步删除队列，并统一提示后台同步结果。 */
export function useNoteDeleteSync(): void {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { toast } = useToast();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const userUuid = session?.user.user_uuid ?? '';

  useEffect(() => {
    if (!userUuid) return undefined;
    let cancelled = false;
    let running = false;
    let rerun = false;
    let timer: number | undefined;
    let retryDelay = RETRY_BASE_MS;

    const clearTimer = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };

    const run = async (): Promise<void> => {
      if (cancelled) return;
      if (running) {
        rerun = true;
        return;
      }
      running = true;
      clearTimer();
      try {
        const { retrying } = await flushPendingNoteDeletes(queryClient, userUuid);
        if (cancelled) return;
        if (retrying && listPendingNoteDeletes(userUuid).length > 0) {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
          timer = window.setTimeout(() => {
            timer = undefined;
            void run();
          }, retryDelay);
          retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
        } else {
          retryDelay = RETRY_BASE_MS;
        }
      } finally {
        running = false;
        if (rerun && !cancelled) {
          rerun = false;
          void run();
        }
      }
    };

    const trigger = () => {
      if (cancelled) return;
      retryDelay = RETRY_BASE_MS;
      void run();
    };

    const offQueue = subscribePendingNoteDeletes(trigger);
    const offResults = subscribeNoteDeleteResults((result) => {
      if (cancelled) return;
      if (result.type === 'success') {
        toast(t('笔记已移入回收站'));
        const current = locationRef.current;
        if (
          current.pathname === `/notes/${result.note_id}` ||
          current.pathname === `/shared/${result.note_id}`
        ) {
          const params = new URLSearchParams(current.search);
          const dir = params.get('dir') ?? '';
          if (current.pathname.startsWith('/shared')) {
            const query = new URLSearchParams();
            const share = params.get('share');
            if (share) query.set('share', share);
            if (dir) query.set('dir', dir);
            const suffix = query.toString();
            navigateRef.current(`/shared${suffix ? `?${suffix}` : ''}`);
          } else {
            navigateRef.current(`/notes${dir ? `?dir=${encodeURIComponent(dir)}` : ''}`);
          }
        }
      } else {
        toast(t('删除失败：{msg}', { msg: result.message }), 'error');
      }
    });
    const onOnline = () => trigger();
    const onStorage = (event: StorageEvent) => {
      if (event.key === PENDING_NOTE_DELETES_STORAGE_KEY) trigger();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('storage', onStorage);
    void run();

    return () => {
      cancelled = true;
      clearTimer();
      offQueue();
      offResults();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('storage', onStorage);
    };
  }, [queryClient, userUuid, toast, t]);
}
