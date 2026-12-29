import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HIDDEN_CLOSE,
  RECONNECT_FIRST,
  RECONNECT_MAX,
  type RecordChangesEvent,
  useRecordChanges,
} from '../../../../packages/ui/src/admin/views/records/useRecordChanges';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { custom: { frogbot: { live: true } } } }),
  }),
}));

class FakeEventSource {
  static all: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, (() => void)[]>();

  constructor(public url: string) {
    FakeEventSource.all.push(this);
  }

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  emit(type: string) {
    this.listeners.get(type)?.forEach((listener) => listener());
  }
}

const made = () => FakeEventSource.all.length;
const latest = () => FakeEventSource.all.at(-1);
const emit = (type: string) => act(() => latest()?.emit(type));
const online = () => act(() => void window.dispatchEvent(new Event('online')));
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

let visibility: DocumentVisibilityState = 'visible';

const setVisibility = (state: DocumentVisibilityState) =>
  act(() => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  });

const watch = () => {
  const events: RecordChangesEvent[] = [];

  const { unmount } = renderHook(() =>
    useRecordChanges({ collections: ['tasks'], onChange: (event) => events.push(event) }),
  );

  return { events, unmount };
};

const failUntilLongestWait = () => {
  for (let delay = RECONNECT_FIRST; delay < RECONNECT_MAX; delay *= 2) {
    emit('error');
    pass(delay);
  }

  emit('error');
};

describe('useRecordChanges when the connection returns', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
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

  it.each([
    ['the browser is online again', online],
    [
      'a tab hidden for a moment is shown again',
      () => {
        setVisibility('hidden');
        setVisibility('visible');
      },
    ],
  ])('reconnects and resyncs within a second once %s', (_name, comeBack) => {
    const { events, unmount } = watch();

    emit('open');
    failUntilLongestWait();

    const before = made();

    comeBack();
    pass(RECONNECT_FIRST);

    expect(made()).toBe(before + 1);

    emit('open');

    expect(events).toEqual([{ changes: [], resync: true }]);

    pass(RECONNECT_MAX * 2);

    expect(made()).toBe(before + 1);

    unmount();
  });

  it('spreads tabs that come back together over the first second', () => {
    const waits = [0, 0.25, 0.999].map((random) => {
      vi.mocked(Math.random).mockReturnValue(random);

      const { unmount } = watch();

      emit('open');
      failUntilLongestWait();

      const before = made();
      let waited = 0;

      online();

      for (; made() === before; waited += 1) pass(1);

      unmount();

      return waited;
    });

    expect(new Set(waits).size).toBe(3);
    expect(Math.max(...waits)).toBeLessThanOrEqual(RECONNECT_FIRST);
  });

  it('opens nothing while a stream is open or being opened', () => {
    const { events, unmount } = watch();

    online();
    pass(RECONNECT_FIRST);

    expect(made()).toBe(1);

    emit('open');
    online();
    pass(RECONNECT_MAX);

    expect(made()).toBe(1);
    expect(events).toEqual([]);

    unmount();
  });

  it('starts the backoff over when an attempt in flight fails after the browser came online', () => {
    const { unmount } = watch();

    emit('open');
    failUntilLongestWait();
    pass(RECONNECT_MAX);

    const before = made();

    online();
    emit('error');
    pass(RECONNECT_FIRST);

    expect(made()).toBe(before + 1);

    unmount();
  });

  it('never postpones a retry that is due sooner', () => {
    vi.mocked(Math.random).mockReturnValue(0.999);

    const { unmount } = watch();

    emit('open');
    emit('error');
    pass(RECONNECT_FIRST - 10);
    online();
    pass(10);

    expect(made()).toBe(2);

    unmount();
  });

  it('retries soon after a laptop slept through its retry', () => {
    const { unmount } = watch();

    emit('open');
    failUntilLongestWait();

    const before = made();

    vi.setSystemTime(Date.now() + 3_600_000);
    online();
    pass(RECONNECT_FIRST);

    expect(made()).toBe(before + 1);

    unmount();
  });

  it('keeps backing off when the server is still down, however often `online` fires', () => {
    const { unmount } = watch();

    emit('open');
    failUntilLongestWait();

    const before = made();

    for (let i = 0; i < 20; i += 1) online();

    pass(RECONNECT_FIRST);

    expect(made()).toBe(before + 1);

    emit('error');
    pass(RECONNECT_FIRST);
    emit('error');
    pass(RECONNECT_FIRST * 2 - 1);

    expect(made()).toBe(before + 2);

    pass(1);

    expect(made()).toBe(before + 3);

    unmount();
  });

  it('leaves a tab hidden for over 60 s closed, and stops listening once nothing subscribes', () => {
    const { unmount } = watch();

    emit('open');
    setVisibility('hidden');
    pass(HIDDEN_CLOSE);
    online();
    pass(RECONNECT_MAX);

    expect(made()).toBe(1);

    unmount();
    setVisibility('visible');
    online();
    pass(RECONNECT_MAX);

    expect(made()).toBe(1);
  });
});
