import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useNow } from '../useNow';

const START = new Date('2026-01-01T10:00:30.000Z').getTime();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useNow', () => {
  it('updates on each minute boundary so the topbar clock keeps moving', () => {
    const { result, unmount } = renderHook(() => useNow());

    expect(result.current).toBe(START);

    act(() => {
      vi.advanceTimersByTime(29_999);
    });
    expect(result.current).toBe(START);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(START + 30_000);

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toBe(START + 90_000);

    unmount();
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(result.current).toBe(START + 90_000);
  });
});
