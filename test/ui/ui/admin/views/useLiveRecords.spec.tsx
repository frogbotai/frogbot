import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  LIVE_BATCH_DELAY,
  type LiveRecordsBatch,
  useLiveRecords,
} from '../../../../../packages/ui/src/admin/views/records/useLiveRecords';
import { useChangeHold } from '../../../../../packages/ui/src/hooks/use-change-hold';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { custom: { frogbot: { live: true } } } }),
  }),
}));

class FakeEventSource {
  static all: FakeEventSource[] = [];
  listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

  constructor(public url: string) {
    FakeEventSource.all.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {}

  emit(type: string, data = '') {
    this.listeners.get(type)?.forEach((listener) => listener({ data } as MessageEvent<string>));
  }
}

type Row = { id: string; title: string; updatedAt: string };

const at = (minute: number) => `2026-12-14T00:0${minute}:00.000Z`;
const push = (changes: { id: number | string; operation?: string; updatedAt: string }[]) =>
  act(() =>
    FakeEventSource.all[0]?.emit(
      'changes',
      JSON.stringify(
        changes.map((change) => ({ collection: 'tasks', operation: 'update', ...change })),
      ),
    ),
  );

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(LIVE_BATCH_DELAY);
  });

describe('useLiveRecords', () => {
  let server: Row[];
  let fetches: string[][];
  let batches: LiveRecordsBatch<Row>[];
  let resyncs: number;

  const render = (rows: Row[]) =>
    renderHook(() =>
      useLiveRecords<Row>({
        apply: (batch) => batches.push(batch),
        collectionSlug: 'tasks',
        fetch: (ids) => {
          fetches.push(ids);

          return Promise.resolve(server.filter((row) => ids.includes(row.id)));
        },
        resync: () => (resyncs += 1),
        rows,
      }),
    );

  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.all = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    server = [];
    fetches = [];
    batches = [];
    resyncs = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gathers changes for 250 ms into one fetch of the ids, then upserts and removes', async () => {
    server = [
      { id: '1', title: 'One, renamed', updatedAt: at(2) },
      { id: '3', title: 'Three', updatedAt: at(2) },
    ];

    const { unmount } = render([
      { id: '1', title: 'One', updatedAt: at(1) },
      { id: '2', title: 'Two', updatedAt: at(1) },
    ]);

    expect(FakeEventSource.all[0]?.url).toBe('/api/frogbot/changes?collections=tasks');

    push([{ id: 1, updatedAt: at(2) }]);

    push([
      { id: 2, updatedAt: at(2) },
      { id: 3, operation: 'create', updatedAt: at(2) },
    ]);

    push([{ id: 4, operation: 'delete', updatedAt: at(2) }]);

    expect(fetches).toEqual([]);

    await flush();

    expect(fetches).toEqual([['1', '2', '3']]);
    expect(batches).toEqual([{ docs: server, missing: ['2'], removed: ['4'] }]);

    unmount();
  });

  it("skips a change the row already holds, such as this tab's own save", async () => {
    const { unmount } = render([{ id: '1', title: 'One', updatedAt: at(2) }]);

    push([{ id: 1, updatedAt: at(2) }]);
    await flush();

    expect(fetches).toEqual([]);
    expect(batches).toEqual([]);

    unmount();
  });

  it('waits while a drag holds changes, then applies them', async () => {
    server = [{ id: '1', title: 'Moved', updatedAt: at(2) }];

    const { unmount } = render([{ id: '1', title: 'One', updatedAt: at(1) }]);
    const drag = renderHook(({ active }) => useChangeHold(active), {
      initialProps: { active: true },
    });

    push([{ id: 1, updatedAt: at(2) }]);
    await flush();

    expect(fetches).toEqual([]);

    drag.rerender({ active: false });
    await flush();

    expect(fetches).toEqual([['1']]);
    expect(batches).toEqual([{ docs: server, missing: [], removed: [] }]);

    drag.unmount();
    unmount();
  });

  it('resyncs after the stream comes back', async () => {
    const { unmount } = render([]);

    act(() => FakeEventSource.all[0]?.emit('error'));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    act(() => FakeEventSource.all[1]?.emit('open'));
    await flush();

    expect(resyncs).toBe(1);

    unmount();
  });
});
