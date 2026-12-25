import { act, render, renderHook } from '@testing-library/react';
import { Suspense, use, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  LIVE_REFRESH_INTERVAL,
  useLiveRefresh,
  usePageRefresh,
} from '../../../../../packages/ui/src/admin/views/records/useLiveRefresh';

const refresh = vi.fn();

vi.mock('@payloadcms/ui', () => ({ useRouter: () => ({ refresh }) }));

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useLiveRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('refreshes at most once a second', async () => {
    const { result, unmount } = renderHook(() => useLiveRefresh());

    act(() => result.current());
    await advance(0);

    expect(refresh).toHaveBeenCalledTimes(1);

    act(() => result.current());
    act(() => result.current());
    await advance(LIVE_REFRESH_INTERVAL - 1);

    expect(refresh).toHaveBeenCalledTimes(1);

    await advance(1);

    expect(refresh).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('shares one schedule across every caller on the page, so two refreshes never overlap', async () => {
    const panel = renderHook(() => useLiveRefresh());
    const changes = renderHook(() => useLiveRefresh());

    act(() => {
      panel.result.current();
      changes.result.current();
    });

    await advance(0);

    expect(refresh).toHaveBeenCalledTimes(1);

    act(() => changes.result.current());
    await advance(LIVE_REFRESH_INTERVAL - 1);

    expect(refresh).toHaveBeenCalledTimes(1);

    await advance(1);

    expect(refresh).toHaveBeenCalledTimes(2);

    changes.unmount();
    panel.unmount();
  });
});

describe('refreshes that take a while', () => {
  let landings: (() => void)[];
  let live: ReturnType<typeof useLiveRefresh>;
  let save: ReturnType<typeof usePageRefresh>;
  let show: (rows: Promise<void>) => void;

  const wait = () =>
    show(
      new Promise((resolve) => {
        landings.push(resolve);
      }),
    );

  const later = (run: () => void) =>
    act(async () => {
      run();
      await Promise.resolve();
    });

  const land = () => later(() => landings.shift()?.());

  const first = Promise.resolve();

  function Rows() {
    const [rows, setRows] = useState(first);

    show = setRows;
    use(rows);

    return null;
  }

  function Live() {
    live = useLiveRefresh();

    return null;
  }

  function Editor() {
    save = usePageRefresh();

    return null;
  }

  function Page({ editor = true, view = true }: { editor?: boolean; view?: boolean }) {
    return (
      <>
        <Suspense>
          <Rows />
        </Suspense>
        {editor ? <Editor /> : null}
        {view ? <Live /> : null}
      </>
    );
  }

  const open = async () => {
    let rendered: ReturnType<typeof render>;

    await act(async () => {
      rendered = render(<Page />);
      await first;
    });

    return rendered!;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    landings = [];
    refresh.mockReset();
    refresh.mockImplementation(wait);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds a live refresh until the refresh after a save has landed', async () => {
    const { unmount } = await open();

    await later(() => void save());
    await later(live);
    await later(() => vi.advanceTimersByTime(LIVE_REFRESH_INTERVAL * 5));

    expect(refresh).toHaveBeenCalledTimes(1);

    await land();

    expect(refresh).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('refreshes once for the saves made during a refresh, after it lands', async () => {
    const { unmount } = await open();
    const landed: string[] = [];

    await later(live);
    await later(() => vi.advanceTimersByTime(0));

    await later(() => {
      void save().then(() => landed.push('title'));
      void save().then(() => landed.push('budget'));
    });

    expect(refresh).toHaveBeenCalledTimes(1);

    await land();

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(landed).toEqual([]);

    await land();

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(landed).toEqual(['title', 'budget']);

    unmount();
  });

  it('changes the URL only once the running refresh has landed', async () => {
    const { unmount } = await open();
    const navigate = vi.fn(wait);

    await later(() => {
      void save();
      void save(navigate);
    });

    expect(navigate).not.toHaveBeenCalled();

    await land();

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('waits for the running refresh when a component that asked for one goes away', async () => {
    const { rerender, unmount } = await open();

    await later(() => {
      void save();
      void save();
    });

    await later(() => rerender(<Page editor={false} />));

    expect(refresh).toHaveBeenCalledTimes(1);

    await land();

    expect(refresh).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('refreshes the next page for nothing that waited on the page before', async () => {
    const { rerender, unmount } = await open();
    const landed = vi.fn();

    await later(() => void save());

    await later(() => {
      void save().then(landed);
      live();
    });

    await later(() => vi.advanceTimersByTime(LIVE_REFRESH_INTERVAL * 5));
    await later(() => rerender(<Page editor={false} view={false} />));

    expect(landed).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('keeps the next list working after a change that arrived once its list had closed', async () => {
    const { rerender, unmount } = await open();
    const landed = vi.fn();

    await later(() => rerender(<Page editor={false} view={false} />));
    live();
    vi.advanceTimersByTime(LIVE_REFRESH_INTERVAL);

    expect(refresh).not.toHaveBeenCalled();

    await later(() => rerender(<Page />));
    await later(() => void save().then(landed));
    await land();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(landed).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('refreshes for an Undo pressed after its view closed', async () => {
    const { rerender, unmount } = await open();

    await later(() => rerender(<Page editor={false} view={false} />));
    await later(() => void save());

    expect(refresh).toHaveBeenCalledTimes(1);

    unmount();
  });
});
