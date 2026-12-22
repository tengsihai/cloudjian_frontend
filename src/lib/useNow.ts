import { useEffect, useState } from 'react';

const MINUTE_MS = 60_000;

/**
 * 返回当前时间戳，并在每个 intervalMs 边界自动更新。
 * 默认对齐整分钟，供顶栏时钟等分钟级展示使用，避免依赖其他重渲染。
 */
export function useNow(intervalMs = MINUTE_MS): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      const current = Date.now();
      const delay = intervalMs - (current % intervalMs);
      timer = window.setTimeout(() => {
        setNow(Date.now());
        schedule();
      }, delay);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [intervalMs]);

  return now;
}
