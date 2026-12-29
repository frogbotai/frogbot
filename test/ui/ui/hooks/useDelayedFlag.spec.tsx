import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDelayedFlag } from '../../../../packages/ui/src/hooks/use-delayed-flag';

describe('useDelayedFlag', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows nothing for a fast load and holds a shown skeleton', () => {
    vi.useFakeTimers();

    const { rerender, result } = renderHook(
      ({ active }: { active: boolean }) => useDelayedFlag(active, 200, 300),
      { initialProps: { active: true } },
    );

    act(() => {
      vi.advanceTimersByTime(150);
    });

    rerender({ active: false });

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(result.current).toBe(false);

    rerender({ active: true });

    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(result.current).toBe(true);

    rerender({ active: false });

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(result.current).toBe(true);

    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(result.current).toBe(false);
  });

  it('hides at once with no hold, and a new wait takes the full delay', () => {
    vi.useFakeTimers();

    const { rerender, result } = renderHook(
      ({ active }: { active: boolean }) => useDelayedFlag(active, 200),
      { initialProps: { active: true } },
    );

    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(result.current).toBe(true);

    rerender({ active: false });

    expect(result.current).toBe(false);

    rerender({ active: true });

    act(() => {
      vi.advanceTimersByTime(199);
    });

    expect(result.current).toBe(false);

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(result.current).toBe(true);
  });
});
