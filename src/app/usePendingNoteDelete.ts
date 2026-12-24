import { useEffect, useState } from 'react';
import { getSession } from '../lib/auth';
import { useOptionalAuth } from './AuthContext';
import {
  PENDING_NOTE_DELETES_STORAGE_KEY,
  pendingNoteDeleteIds,
  subscribePendingNoteDeletes,
} from '../lib/noteDeleteQueue';

/** 当前账号待后台同步删除的笔记 ID 集合，用于在列表/图谱中隐藏乐观删除的条目。 */
export function usePendingNoteDeleteIds(): Set<string> {
  const auth = useOptionalAuth();
  const userUuid = auth ? (auth.session?.user.user_uuid ?? '') : (getSession()?.user.user_uuid ?? '');
  const [ids, setIds] = useState<Set<string>>(() => pendingNoteDeleteIds(userUuid));

  useEffect(() => {
    const refresh = () => setIds(pendingNoteDeleteIds(userUuid));
    refresh();
    const unsubscribe = subscribePendingNoteDeletes(refresh);
    const onStorage = (event: StorageEvent) => {
      if (event.key === PENDING_NOTE_DELETES_STORAGE_KEY) refresh();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsubscribe();
      window.removeEventListener('storage', onStorage);
    };
  }, [userUuid]);

  return ids;
}
