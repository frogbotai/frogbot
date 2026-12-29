import { act, cleanup, renderHook } from '@testing-library/react';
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

let apiRoute = '/api';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: apiRoute } },
    getEntityConfig: () => ({ admin: { custom: { frogbot: { live: true } } } }),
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

describe('useRecordChanges stream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    stubEventSource();
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('holds no connection after a page with two collections unmounts in one commit', () => {
    const { unmount } = renderHook(() => {
      useRecordChanges({ collections: ['tasks'], onChange: () => undefined });
      useRecordChanges({ collections: ['projects'], onChange: () => undefined });
    });

    act(() => openSources().forEach((source) => source.emit('open')));

    expect(openSources()).toHaveLength(1);

    unmount();

    expect(openSources().map(({ url }) => url)).toEqual([]);
  });

  it('keeps delivering to the other subscriber of the same collection when one unmounts', () => {
    const kept: RecordChangesEvent[] = [];

    renderHook(() => useRecordChanges({ collections: ['tasks'], onChange: (e) => kept.push(e) }));
    const gone = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: () => undefined }),
    );

    act(() => openSources()[0]?.emit('open'));
    gone.unmount();

    expect(FakeEventSource.all).toHaveLength(1);

    act(() => openSources()[0]?.emit('changes', JSON.stringify([change('tasks', 1)])));

    expect(kept).toEqual([{ changes: [change('tasks', 1)], resync: false }]);
  });

  it('does not deliver one change twice while the stream switches URL', () => {
    const tasks: RecordChangesEvent[] = [];

    renderHook(() => useRecordChanges({ collections: ['tasks'], onChange: (e) => tasks.push(e) }));
    const projects = renderHook(() =>
      useRecordChanges({ collections: ['projects'], onChange: () => undefined }),
    );

    act(() => openSources().forEach((source) => source.emit('open')));

    expect(openSources()).toHaveLength(1);

    projects.unmount();

    expect(openSources()).toHaveLength(2);

    const message = JSON.stringify([change('tasks', 1)]);

    act(() => openSources().forEach((source) => source.emit('changes', message)));

    expect(tasks.flatMap((event) => event.changes)).toHaveLength(1);
  });

  it('stops retrying once hidden 60 s and resyncs each subscriber once when shown', () => {
    const a: RecordChangesEvent[] = [];
    const b: RecordChangesEvent[] = [];

    renderHook(() => useRecordChanges({ collections: ['tasks'], onChange: (e) => a.push(e) }));
    renderHook(() => useRecordChanges({ collections: ['projects'], onChange: (e) => b.push(e) }));
    act(() => openSources()[0]?.emit('open'));

    act(() => setVisibility('hidden'));
    act(() => openSources()[0]?.emit('error'));

    act(() => {
      vi.advanceTimersByTime(HIDDEN_CLOSE + RECONNECT_FIRST * 200);
    });

    expect(openSources()).toHaveLength(0);

    act(() => setVisibility('visible'));

    expect(openSources()).toHaveLength(1);

    act(() => openSources()[0]?.emit('open'));

    expect(a).toEqual([{ changes: [], resync: true }]);
    expect(b).toEqual([{ changes: [], resync: true }]);
  });

  it("opens the stream under the config's api route", () => {
    apiRoute = '/cms-api';
    renderHook(() => useRecordChanges({ collections: ['tasks'], onChange: () => undefined }));
    apiRoute = '/api';

    expect(openSources()[0]?.url).toBe('/cms-api/frogbot/changes?collections=tasks');
  });

  it('closes the first connection when the URL changes twice before either new one opens', () => {
    const tasks: RecordChangesEvent[] = [];

    renderHook(() => useRecordChanges({ collections: ['tasks'], onChange: (e) => tasks.push(e) }));
    act(() => openSources()[0]?.emit('open'));

    const first = openSources()[0];

    renderHook(() => useRecordChanges({ collections: ['projects'], onChange: () => undefined }));
    renderHook(() => useRecordChanges({ collections: ['notes'], onChange: () => undefined }));

    expect(FakeEventSource.all.map(({ url }) => url)).toEqual([
      '/api/frogbot/changes?collections=tasks',
      '/api/frogbot/changes?collections=projects,tasks',
      '/api/frogbot/changes?collections=notes,projects,tasks',
    ]);

    act(() => FakeEventSource.all[2]?.emit('open'));

    expect(openSources().map(({ url }) => url)).toEqual([
      '/api/frogbot/changes?collections=notes,projects,tasks',
    ]);

    const message = JSON.stringify([change('tasks', 1)]);

    act(() => [first, ...openSources()].forEach((source) => source.emit('changes', message)));

    expect(tasks.flatMap((event) => event.changes)).toHaveLength(1);
  });

  it('closes the open connection when all subscribers leave while a new one is connecting', () => {
    const first = renderHook(() =>
      useRecordChanges({ collections: ['tasks'], onChange: () => undefined }),
    );

    act(() => openSources()[0]?.emit('open'));

    const second = renderHook(() =>
      useRecordChanges({ collections: ['projects', 'tasks'], onChange: () => undefined }),
    );

    expect(openSources()).toHaveLength(2);

    first.unmount();
    second.unmount();

    expect(openSources().map(({ url }) => url)).toEqual([]);
  });
});
