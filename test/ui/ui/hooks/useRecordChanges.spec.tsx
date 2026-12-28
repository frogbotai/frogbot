import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HIDDEN_CLOSE,
  RECONNECT_FIRST,
  type RecordChangesEvent,
  useRecordChanges,
} from '../../../../packages/ui/src/admin/views/records/useRecordChanges';
import {
  FakeEventSource,
  openSources,
  stubEventSource,
} from '../../../__helpers/shared/fakeEventSource.js';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) => ({
      admin: { custom: { frogbot: collectionSlug === 'usage-logs' ? {} : { live: true } } },
    }),
  }),
}));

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

class FakeBroadcastChannel {
  static open = new Set<FakeBroadcastChannel>();

  onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(readonly name: string) {
    FakeBroadcastChannel.open.add(this);
  }

  close() {
    FakeBroadcastChannel.open.delete(this);
  }

  postMessage(data: unknown) {
    FakeBroadcastChannel.open.forEach((channel) => {
      if (channel !== this && channel.name === this.name) channel.onmessage?.({ data });
    });
  }
}

const showOtherTab = (id: number) =>
  act(() => {
    const [{ name }] = [...FakeBroadcastChannel.open];
    const other = new FakeBroadcastChannel(name);

    other.postMessage(id);
    other.close();
  });

describe('useRecordChanges', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    stubEventSource();
    FakeBroadcastChannel.open.clear();
    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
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

    act(() => openSources().forEach((source) => source.emit('open')));

    expect(openSources()).toHaveLength(1);
    expect(openSources()[0]?.url).toBe('/api/frogbot/changes?collections=projects,tasks');
    expect(openSources()[0]?.init).toEqual({ withCredentials: true });

    act(() =>
      openSources()[0]?.emit(
        'changes',
        JSON.stringify([change('tasks', 1), change('projects', 2)]),
      ),
    );

    expect(tasks).toEqual([{ changes: [change('tasks', 1)], resync: false }]);
    expect(projects).toEqual([{ changes: [change('projects', 2)], resync: false }]);

    second.unmount();
    act(() => openSources().at(-1)?.emit('open'));

    expect(openSources()).toHaveLength(1);
    expect(openSources()[0]?.url).toBe('/api/frogbot/changes?collections=tasks');

    first.unmount();

    expect(openSources()).toHaveLength(0);
  });

  it('leaves out a collection that publishes nothing, so it never breaks the shared stream', () => {
    const logs = renderHook(() =>
      useRecordChanges({ collections: ['usage-logs'], onChange: () => undefined }),
    );

    expect(openSources()).toHaveLength(0);

    const tasks = renderHook(() =>
      useRecordChanges({ collections: ['tasks', 'usage-logs'], onChange: () => undefined }),
    );

    expect(openSources()).toHaveLength(1);
    expect(openSources()[0]?.url).toBe('/api/frogbot/changes?collections=tasks');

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

    expect(openSources()).toHaveLength(0);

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

    expect(openSources()).toHaveLength(1);

    act(() => setVisibility('visible'));
    act(() => setVisibility('hidden'));

    act(() => {
      vi.advanceTimersByTime(HIDDEN_CLOSE);
    });

    expect(openSources()).toHaveLength(0);

    act(() => setVisibility('visible'));

    expect(openSources()).toHaveLength(1);

    act(() => openSources()[0]?.emit('open'));

    expect(events).toEqual([{ changes: [], resync: true }]);

    unmount();
  });

  it('closes at once when a fourth other tab is shown, then resyncs when it comes back', () => {
    const events: RecordChangesEvent[] = [];
    const { unmount } = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: (event) => events.push(event) }),
    );

    act(() => openSources()[0]?.emit('open'));
    act(() => setVisibility('hidden'));

    [1, 2, 3, 1, 3].forEach(showOtherTab);

    expect(openSources()).toHaveLength(1);

    showOtherTab(4);

    expect(openSources()).toHaveLength(0);

    act(() => setVisibility('visible'));

    expect(openSources()).toHaveLength(1);

    act(() => openSources()[0]?.emit('open'));

    expect(events).toEqual([{ changes: [], resync: true }]);

    unmount();

    expect(FakeBroadcastChannel.open.size).toBe(0);
  });

  it('counts only the tabs shown since it was hidden', () => {
    const { unmount } = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: () => undefined }),
    );

    [1, 2, 3, 4].forEach(showOtherTab);
    act(() => setVisibility('hidden'));
    showOtherTab(5);

    expect(openSources()).toHaveLength(1);

    unmount();
  });

  it('keeps its stream while someone flips between it and other tabs', () => {
    const { unmount } = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: () => undefined }),
    );

    act(() => openSources()[0]?.emit('open'));

    for (let other = 1; other <= 10; other++) {
      act(() => setVisibility('hidden'));
      showOtherTab(other);
      act(() => setVisibility('visible'));
    }

    expect(FakeEventSource.all).toHaveLength(1);
    expect(openSources()).toHaveLength(1);

    unmount();
  });

  it('tells the other tabs when it opens in front and each time it is shown', () => {
    const heard: unknown[] = [];
    const other = new FakeBroadcastChannel('frogbot-changes:/api');

    other.onmessage = ({ data }) => heard.push(data);

    const { unmount } = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: () => undefined }),
    );

    expect(heard).toHaveLength(1);

    act(() => setVisibility('hidden'));

    expect(heard).toHaveLength(1);

    act(() => setVisibility('visible'));

    expect(heard).toHaveLength(2);
    expect(new Set(heard).size).toBe(1);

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

    expect(openSources()).toHaveLength(1);
    expect(events).toEqual([]);

    act(() => openSources()[0]?.emit('open'));

    expect(events).toEqual([{ changes: [], resync: true }]);

    act(() => openSources()[0]?.emit('changes', JSON.stringify([change('tasks', 1)])));

    expect(events.at(-1)).toEqual({ changes: [change('tasks', 1)], resync: false });

    unmount();

    expect(openSources()).toHaveLength(0);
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

    act(() => openSources()[0]?.emit('open'));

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
    act(() => openSources()[0]?.emit('error'));

    expect(openSources()).toHaveLength(0);

    act(() => {
      vi.advanceTimersByTime(RECONNECT_FIRST);
    });

    act(() => openSources()[0]?.emit('open'));

    expect(events).toEqual([{ changes: [], resync: true }]);

    unmount();
  });
});
