import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  isRetryable,
  readViewLoadError,
  useDelayedFlag,
  useViewRecords,
  VIEW_RETRY_DELAY,
  ViewLoadError,
} from '../../../../../packages/ui/src/admin/views/records/useViewRecords';

type Props = { key: string; load: (signal: AbortSignal) => Promise<string[]> };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });

  return { promise, reject, resolve };
}

const renderRecords = (initialProps: Props) =>
  renderHook(
    (props: Props) => useViewRecords<string[]>({ ...props, placeholder: (previous) => previous }),
    { initialProps },
  );

describe('useViewRecords', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads, then keeps the old records on screen while a new key refetches', async () => {
    const second = deferred<string[]>();
    const { rerender, result } = renderRecords({
      key: 'a',
      load: () => Promise.resolve(['one']),
    });

    expect(result.current.status).toBe('loading');

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.data).toEqual(['one']);

    rerender({ key: 'b', load: () => second.promise });

    expect(result.current).toMatchObject({ data: ['one'], status: 'refreshing' });

    await act(async () => {
      second.resolve(['two']);
      await second.promise;
    });

    expect(result.current).toMatchObject({ data: ['two'], status: 'ready' });
  });

  it('shows a cached key at once when it comes back', async () => {
    const load = vi.fn((key: string) => Promise.resolve([key]));
    const { rerender, result } = renderRecords({ key: 'a', load: () => load('a') });

    await waitFor(() => expect(result.current.data).toEqual(['a']));
    rerender({ key: 'b', load: () => load('b') });
    await waitFor(() => expect(result.current.data).toEqual(['b']));
    rerender({ key: 'a', load: () => new Promise<string[]>(() => undefined) });

    expect(result.current).toMatchObject({ data: ['a'], status: 'refreshing' });
  });

  it('never reports an aborted load, so a stale request leaves no error', async () => {
    const first = deferred<string[]>();
    const { rerender, result } = renderRecords({
      key: 'a',
      load: (signal) => {
        signal.addEventListener('abort', () =>
          first.reject(new DOMException('aborted', 'AbortError')),
        );

        return first.promise;
      },
    });

    rerender({ key: 'b', load: () => Promise.resolve(['b']) });

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.error).toBeUndefined();
    expect(result.current.data).toEqual(['b']);
  });

  it('retries a network failure once by itself, and keeps the error after that', async () => {
    vi.useFakeTimers();

    const load = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    const { result } = renderRecords({ key: 'a', load });

    await act(() => Promise.resolve());

    expect(result.current.status).toBe('error');
    expect(load).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(VIEW_RETRY_DELAY));

    expect(load).toHaveBeenCalledTimes(2);

    await act(() => vi.advanceTimersByTimeAsync(VIEW_RETRY_DELAY * 2));

    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('error');
  });

  it('does not retry a 500 by itself; Retry runs it again from the skeleton', async () => {
    const load = vi
      .fn<() => Promise<string[]>>()
      .mockRejectedValueOnce(new ViewLoadError('Something went wrong.', 500))
      .mockResolvedValueOnce(['one']);

    const { result } = renderRecords({ key: 'a', load });

    await waitFor(() => expect(result.current.status).toBe('error'));

    expect(result.current.error?.message).toBe('Something went wrong.');

    act(() => {
      result.current.retry();
    });

    expect(result.current.status).toBe('loading');

    await waitFor(() => expect(result.current.data).toEqual(['one']));
  });

  it('keeps the records on screen when a refetch fails', async () => {
    const { rerender, result } = renderRecords({
      key: 'a',
      load: () => Promise.resolve(['one']),
    });

    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ key: 'b', load: () => Promise.reject(new ViewLoadError('Forbidden', 403)) });

    await waitFor(() => expect(result.current.status).toBe('error'));

    expect(result.current.data).toEqual(['one']);
  });

  it('changes the records on screen through setData', async () => {
    const { result } = renderRecords({ key: 'a', load: () => Promise.resolve(['one']) });

    await waitFor(() => expect(result.current.status).toBe('ready'));

    act(() => {
      result.current.setData((rows) => [...rows, 'two']);
    });

    expect(result.current.data).toEqual(['one', 'two']);
  });
});

describe('isRetryable and readViewLoadError', () => {
  it('retries the network and gateway failures only', () => {
    expect(isRetryable(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryable(new ViewLoadError('Bad gateway', 502))).toBe(true);
    expect(isRetryable(new ViewLoadError('Something went wrong.', 500))).toBe(false);
    expect(isRetryable(new ViewLoadError('Forbidden', 403))).toBe(false);
  });

  it("reads the server's first message and the status", async () => {
    const error = await readViewLoadError(
      new Response('{"errors":[{"message":"Not allowed."}]}', { status: 403 }),
    );

    expect(error).toMatchObject({ message: 'Not allowed.', status: 403 });
  });
});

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
});
