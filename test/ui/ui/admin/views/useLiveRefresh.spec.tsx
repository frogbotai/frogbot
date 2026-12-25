import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  LIVE_REFRESH_INTERVAL,
  useLiveRefresh,
  useRefreshNow,
} from '../../../../../packages/ui/src/admin/views/records/useLiveRefresh';
import { useChangeHold } from '../../../../../packages/ui/src/hooks/use-change-hold';

const refresh = vi.fn();
const replace = vi.fn();

vi.mock('@payloadcms/ui', () => ({ useRouter: () => ({ refresh, replace }) }));

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe('useLiveRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('refreshes at most once a second', () => {
    const { result, unmount } = renderHook(() => useLiveRefresh());

    act(() => result.current());
    advance(0);

    expect(refresh).toHaveBeenCalledTimes(1);

    act(() => result.current());
    act(() => result.current());
    advance(LIVE_REFRESH_INTERVAL - 1);

    expect(refresh).toHaveBeenCalledTimes(1);

    advance(1);

    expect(refresh).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('shares one schedule across every caller on the page, so two refreshes never overlap', () => {
    const panel = renderHook(() => useLiveRefresh());
    const changes = renderHook(() => useLiveRefresh());

    act(() => {
      panel.result.current();
      changes.result.current();
    });

    advance(0);

    expect(refresh).toHaveBeenCalledTimes(1);

    act(() => changes.result.current());
    advance(LIVE_REFRESH_INTERVAL - 1);

    expect(refresh).toHaveBeenCalledTimes(1);

    advance(1);

    expect(refresh).toHaveBeenCalledTimes(2);

    changes.unmount();
    panel.unmount();
  });

  it('waits while a cell editor or inline add holds text', () => {
    const { result, unmount } = renderHook(() => useLiveRefresh());
    const editing = renderHook(({ active }) => useChangeHold(active), {
      initialProps: { active: true },
    });

    act(() => result.current());
    advance(LIVE_REFRESH_INTERVAL);

    expect(refresh).not.toHaveBeenCalled();

    editing.rerender({ active: false });

    expect(refresh).toHaveBeenCalledTimes(1);

    editing.unmount();
    unmount();
  });

  it('waits for a person’s own refresh, which runs at once, and then runs one time', async () => {
    let land = () => {};

    replace.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        land = resolve;
      }),
    );

    const live = renderHook(() => useLiveRefresh());
    const own = renderHook(() => useRefreshNow());

    act(() => own.result.current[1]());

    expect(replace).toHaveBeenCalledTimes(1);
    expect(own.result.current[0]).toBe(true);

    act(() => live.result.current());
    advance(LIVE_REFRESH_INTERVAL);
    act(() => live.result.current());
    advance(LIVE_REFRESH_INTERVAL);

    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      land();
      await Promise.resolve();
    });

    expect(own.result.current[0]).toBe(false);
    expect(refresh).toHaveBeenCalledTimes(1);

    own.unmount();
    live.unmount();
  });
});
