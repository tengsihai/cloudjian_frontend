import { useCallback, useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { storageGet, storageSet } from './storage';

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * 三栏工作区的列宽：默认值 / 最小宽度 / 最大宽度，拖拽分割条调整，宽度记在浏览器本地。
 * `max` 传函数时在每次开始拖拽时求值，便于按窗口剩余空间动态收口。
 */
export function usePaneWidth(
  storageKey: string,
  initial: number,
  min: number,
  max: number | (() => number),
) {
  const maxOf = useCallback(() => (typeof max === 'function' ? max() : max), [max]);
  const [width, setWidth] = useState(() => {
    const stored = Number(storageGet(storageKey));
    return clamp(Number.isFinite(stored) && stored > 0 ? stored : initial, min, maxOf());
  });

  useEffect(() => {
    storageSet(storageKey, String(Math.round(width)));
  }, [storageKey, width]);

  useEffect(() => {
    const onResize = () => setWidth((current) => clamp(current, min, maxOf()));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [min, maxOf]);

  const startDrag = useCallback(
    (event: ReactPointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = width;
      const limit = maxOf();
      const onMove = (move: PointerEvent) => {
        setWidth(clamp(startWidth + move.clientX - startX, min, limit));
      };
      const stop = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', stop);
        window.removeEventListener('pointercancel', stop);
        document.body.classList.remove('pane-resizing');
      };
      document.body.classList.add('pane-resizing');
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
    },
    [maxOf, min, width],
  );

  return { width, setWidth, startDrag };
}
