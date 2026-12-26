import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HIDDEN_CLOSE,
  RECONNECT_FIRST,
  type RecordChangesEvent,
  useRecordChanges,
} from '../../../../packages/ui/src/admin/views/records/useRecordChanges';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) => ({
      admin: { custom: { frogbot: collectionSlug === 'usage-logs' ? {} : { live: true } } },
    }),
  }),
}));

class FakeEventSource {
  static all: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

  constructor(
    public url: string,
    public init?: EventSourceInit,
  ) {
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

const open = () => FakeEventSource.all.filter((source) => !source.closed);
const change = (collection: string, id: number) => ({
  collection,
  id,
  operation: 'update',
  updatedAt: '2026-12-14T00:00:00.000Z',
});

let visibility: DocumentVisibilityState = 'visible';

const setVisibility = (state: DocumentVisibilityState) => {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('useRecordChanges', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.all = [];
    visibility = 'visible';
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shares one stream between subscribers and gives each only its collections', () => {
    const tasks: RecordChangesEvent[] = [];
    const projects: RecordChangesEvent[] = [];

    const first = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: (event) => tasks.push(event) }),
    );

    const second = renderHook(() =>
      useRecordChanges({ collections: ['projects'], onChange: (event) => projects.push(event) }),
    );

    act(() => open().forEach((source) => source.emit('open')));

    expect(open()).toHaveLength(1);
    expect(open()[0]?.url).toBe('/api/frogbot/changes?collections=projects,tasks');
    expect(open()[0]?.init).toEqual({ withCredentials: true });

    act(() =>
      open()[0]?.emit('changes', JSON.stringify([change('tasks', 1), change('projects', 2)])),
    );

    expect(tasks).toEqual([{ changes: [change('tasks', 1)], resync: false }]);
    expect(projects).toEqual([{ changes: [change('projects', 2)], resync: false }]);

    second.unmount();
    act(() => open().at(-1)?.emit('open'));

    expect(open()).toHaveLength(1);
    expect(open()[0]?.url).toBe('/api/frogbot/changes?collections=tasks');

    first.unmount();

    expect(open()).toHaveLength(0);
  });

  it('leaves out a collection that publishes nothing, so it never breaks the shared stream', () => {
    const logs = renderHook(() =>
      useRecordChanges({ collections: ['usage-logs'], onChange: () => undefined }),
    );

    expect(open()).toHaveLength(0);

    const tasks = renderHook(() =>
      useRecordChanges({ collections: ['tasks', 'usage-logs'], onChange: () => undefined }),
    );

    expect(open()).toHaveLength(1);
    expect(open()[0]?.url).toBe('/api/frogbot/changes?collections=tasks');

    logs.unmount();
    tasks.unmount();
  });

  it('reconnects with a doubling backoff and asks for a resync once back', () => {
    const events: RecordChangesEvent[] = [];
    const { unmount } = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: (event) => events.push(event) }),
    );

    act(() => FakeEventSource.all[0]?.emit('open'));
    act(() => FakeEventSource.all[0]?.emit('error'));

    expect(open()).toHaveLength(0);

    act(() => {
      vi.advanceTimersByTime(RECONNECT_FIRST - 1);
    });

    expect(FakeEventSource.all).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(FakeEventSource.all).toHaveLength(2);

    act(() => FakeEventSource.all[1]?.emit('error'));

    act(() => {
      vi.advanceTimersByTime(RECONNECT_FIRST * 2 - 1);
    });

    expect(FakeEventSource.all).toHaveLength(2);

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(FakeEventSource.all).toHaveLength(3);

    expect(events).toEqual([]);

    act(() => FakeEventSource.all[2]?.emit('open'));

    expect(events).toEqual([{ changes: [], resync: true }]);

    unmount();
  });

  it('closes after 60 s hidden and resyncs when the tab comes back', () => {
    const events: RecordChangesEvent[] = [];
    const { unmount } = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: (event) => events.push(event) }),
    );

    act(() => FakeEventSource.all[0]?.emit('open'));

    act(() => setVisibility('hidden'));

    act(() => {
      vi.advanceTimersByTime(HIDDEN_CLOSE - 1);
    });

    expect(open()).toHaveLength(1);

    act(() => setVisibility('visible'));
    act(() => setVisibility('hidden'));

    act(() => {
      vi.advanceTimersByTime(HIDDEN_CLOSE);
    });

    expect(open()).toHaveLength(0);

    act(() => setVisibility('visible'));

    expect(open()).toHaveLength(1);

    act(() => open()[0]?.emit('open'));

    expect(events).toEqual([{ changes: [], resync: true }]);

    unmount();
  });

  it('opens no stream in a tab that starts hidden, then connects and resyncs when shown', () => {
    visibility = 'hidden';

    const events: RecordChangesEvent[] = [];
    const { unmount } = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: (event) => events.push(event) }),
    );

    act(() => {
      vi.advanceTimersByTime(HIDDEN_CLOSE * 2);
    });

    expect(FakeEventSource.all).toHaveLength(0);

    act(() => setVisibility('visible'));

    expect(open()).toHaveLength(1);
    expect(events).toEqual([]);

    act(() => open()[0]?.emit('open'));

    expect(events).toEqual([{ changes: [], resync: true }]);

    act(() => open()[0]?.emit('changes', JSON.stringify([change('tasks', 1)])));

    expect(events.at(-1)).toEqual({ changes: [change('tasks', 1)], resync: false });

    unmount();

    expect(open()).toHaveLength(0);
  });

  it('resyncs once when a tab that started hidden is hidden again mid-connect', () => {
    visibility = 'hidden';

    const events: RecordChangesEvent[] = [];
    const { unmount } = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: (event) => events.push(event) }),
    );

    act(() => setVisibility('visible'));
    act(() => setVisibility('hidden'));
    act(() => setVisibility('visible'));

    expect(FakeEventSource.all).toHaveLength(1);

    act(() => open()[0]?.emit('open'));

    expect(events).toEqual([{ changes: [], resync: true }]);

    unmount();
  });

  it('keeps the resync owed when the server is down as a hidden tab is first shown', () => {
    visibility = 'hidden';

    const events: RecordChangesEvent[] = [];
    const { unmount } = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: (event) => events.push(event) }),
    );

    act(() => setVisibility('visible'));
    act(() => open()[0]?.emit('error'));

    expect(open()).toHaveLength(0);

    act(() => {
      vi.advanceTimersByTime(RECONNECT_FIRST);
    });

    act(() => open()[0]?.emit('open'));

    expect(events).toEqual([{ changes: [], resync: true }]);

    unmount();
  });
});
