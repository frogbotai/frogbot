import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  LIVE_BATCH_DELAY,
  type LiveRecordsBatch,
  useLiveRecords,
} from '../../../../../packages/ui/src/admin/views/records/useLiveRecords';
import {
  LIVE_REFRESH_INTERVAL,
  useLiveRefresh,
} from '../../../../../packages/ui/src/admin/views/records/useLiveRefresh';
import { useChangeHold } from '../../../../../packages/ui/src/hooks/use-change-hold';

const routerRefresh = vi.fn();

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { custom: { frogbot: { live: true } } } }),
  }),
  useRouter: () => ({ refresh: routerRefresh }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

class FakeEventSource {
  static all: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

  constructor(public url: string) {
    FakeEventSource.all.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  emit(type: string, data = '') {
    this.listeners.get(type)?.forEach((listener) => listener({ data } as MessageEvent<string>));
  }
}

type Row = { id: string; updatedAt: string };

const at = (minute: number) => `2026-12-14T00:0${minute}:00.000Z`;
const latestOpen = () => FakeEventSource.all.filter((source) => !source.closed).at(-1);
const push = (collection: string, ids: (number | string)[], minute = 2) =>
  act(() =>
    latestOpen()?.emit(
      'changes',
      JSON.stringify(
        ids.map((id) => ({ collection, id, operation: 'update', updatedAt: at(minute) })),
      ),
    ),
  );

const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe('useLiveRecords', () => {
  let fetches: { collection: string; ids: string[] }[];
  let batches: LiveRecordsBatch<Row>[];

  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.all = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    fetches = [];
    batches = [];
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps following changes after the collection switches with a batch pending', async () => {
    const { rerender } = renderHook(
      ({ slug }: { slug: string }) =>
        useLiveRecords<Row>({
          apply: (batch) => batches.push(batch),
          collectionSlug: slug,
          fetch: (ids) => {
            fetches.push({ collection: slug, ids });

            return Promise.resolve(ids.map((id) => ({ id, updatedAt: at(2) })));
          },
          resync: () => undefined,
          rows: [],
        }),
      { initialProps: { slug: 'tasks' } },
    );

    push('tasks', [1]);
    rerender({ slug: 'projects' });
    push('projects', [7]);
    await wait(LIVE_BATCH_DELAY * 4);

    expect(fetches).toEqual([{ collection: 'projects', ids: ['7'] }]);
    expect(batches).toHaveLength(1);
  });

  it('applies every change that arrived during a drag, in one fetch, after the drag', async () => {
    const { unmount } = renderHook(() =>
      useLiveRecords<Row>({
        apply: (batch) => batches.push(batch),
        collectionSlug: 'tasks',
        fetch: (ids) => {
          fetches.push({ collection: 'tasks', ids });

          return Promise.resolve(ids.map((id) => ({ id, updatedAt: at(2) })));
        },
        resync: () => undefined,
        rows: [],
      }),
    );

    const drag = renderHook(({ active }) => useChangeHold(active), {
      initialProps: { active: true },
    });

    push('tasks', [1]);
    await wait(LIVE_BATCH_DELAY * 2);
    push('tasks', [2]);
    await wait(LIVE_BATCH_DELAY * 2);
    push('tasks', [3]);
    await wait(LIVE_BATCH_DELAY * 2);

    expect(fetches).toEqual([]);

    drag.rerender({ active: false });
    await wait(LIVE_BATCH_DELAY * 2);

    expect(fetches.map(({ ids }) => ids)).toEqual([['1', '2', '3']]);
    expect(batches.flatMap(({ docs }) => docs.map(({ id }) => id))).toEqual(['1', '2', '3']);

    drag.unmount();
    unmount();
  });

  it('never fetches ids of another collection carried on the shared stream', async () => {
    const other = renderHook(() =>
      useLiveRecords<Row>({
        apply: () => undefined,
        collectionSlug: 'projects',
        fetch: () => Promise.resolve([]),
        resync: () => undefined,
        rows: [],
      }),
    );

    const { unmount } = renderHook(() =>
      useLiveRecords<Row>({
        apply: (batch) => batches.push(batch),
        collectionSlug: 'tasks',
        fetch: (ids) => {
          fetches.push({ collection: 'tasks', ids });

          return Promise.resolve([]);
        },
        resync: () => undefined,
        rows: [],
      }),
    );

    act(() => FakeEventSource.all.forEach((source) => source.emit('open')));
    push('projects', [5, 6]);
    await wait(LIVE_BATCH_DELAY * 2);

    expect(fetches).toEqual([]);
    expect(batches).toEqual([]);

    unmount();
    other.unmount();
  });
});

describe('useLiveRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    routerRefresh.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('throttles to once a second and never drops the trailing change, around a hold', async () => {
    const { result, unmount } = renderHook(() => useLiveRefresh());
    const editing = renderHook(({ active }) => useChangeHold(active), {
      initialProps: { active: true },
    });

    act(() => result.current());
    await wait(LIVE_REFRESH_INTERVAL * 3);
    act(() => result.current());

    expect(routerRefresh).not.toHaveBeenCalled();

    editing.rerender({ active: false });

    expect(routerRefresh).toHaveBeenCalledTimes(1);

    act(() => result.current());
    await wait(LIVE_REFRESH_INTERVAL - 1);

    expect(routerRefresh).toHaveBeenCalledTimes(1);

    await wait(1);

    expect(routerRefresh).toHaveBeenCalledTimes(2);

    act(() => result.current());
    act(() => result.current());
    await wait(LIVE_REFRESH_INTERVAL);

    expect(routerRefresh).toHaveBeenCalledTimes(3);

    editing.unmount();
    unmount();
  });
});
