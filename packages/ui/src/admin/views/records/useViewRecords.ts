'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Where a view's records stand: first load, a refetch with old records on screen, done, or failed. */
export type ViewRecordsStatus = 'error' | 'loading' | 'ready' | 'refreshing';

/** A failed load, with the HTTP status when the server answered. */
export class ViewLoadError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ViewLoadError';
    this.status = status;
  }
}

/** The error a failed listing response stands for: the server's first message and its status. */
export async function readViewLoadError(response: Response): Promise<ViewLoadError> {
  const body = (await Promise.resolve()
    .then(() => response.json())
    .catch(() => ({}))) as {
    errors?: { message?: string }[];
    message?: string;
  };

  return new ViewLoadError(
    body.errors?.[0]?.message ?? body.message ?? response.statusText,
    response.status,
  );
}

/** One load a view can run or prefetch: a stable key for its query and the request itself. */
export type ViewRecordsRequest<T> = {
  key: string;
  load: (signal: AbortSignal) => Promise<T>;
};

export type UseViewRecordsProps<T> = ViewRecordsRequest<T> & {
  /** Off until the view can build its query, such as before the time zone resolves. */
  enabled?: boolean;
  /** What to show from the previous data while a new key loads without a cached result. */
  placeholder?: (previous: T) => T | undefined;
  /** Loads to run at idle time after a success, such as the next and previous range. */
  prefetch?: ViewRecordsRequest<T>[];
};

export type ViewRecords<T> = {
  data?: T;
  error?: Error;
  /**
   * Runs the current load again quietly: the data on screen stays, with no refreshing state. Only
   * the newest refresh applies, and one that `setData` changed data under runs again.
   */
  refresh: () => void;
  /** Runs the current load again, showing the skeleton when no data is on screen. */
  retry: () => void;
  /** Changes the data on screen, such as after a save in the record panel. */
  setData: (update: (current: T) => T) => void;
  status: ViewRecordsStatus;
};

/** Cached results per view: at most this many keys. */
export const VIEW_CACHE_SIZE = 6;
/** How long a cached result is shown before its refetch lands. */
export const VIEW_CACHE_AGE = 5 * 60_000;
/** The wait before the one automatic retry of a network or 5xx failure. */
export const VIEW_RETRY_DELAY = 2000;

type CacheEntry<T> = { at: number; data: T };

type State<T> = { data?: T; error?: Error; key?: string; status: ViewRecordsStatus };

function isAbort(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof DOMException && error.name === 'AbortError');
}

/** Whether a failure is worth one automatic retry: the network, or a 502, 503 or 504. */
export function isRetryable(error: unknown): boolean {
  if (error instanceof ViewLoadError) return [502, 503, 504].includes(error.status ?? 0);

  return error instanceof TypeError;
}

function remember<T>(cache: Map<string, CacheEntry<T>>, key: string, data: T): void {
  cache.delete(key);
  cache.set(key, { at: Date.now(), data });

  while (cache.size > VIEW_CACHE_SIZE) cache.delete(cache.keys().next().value as string);
}

function fresh<T>(cache: Map<string, CacheEntry<T>>, key: string): T | undefined {
  const entry = cache.get(key);

  if (!entry || Date.now() - entry.at > VIEW_CACHE_AGE) return undefined;

  return entry.data;
}

function onIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run);

    return () => window.cancelIdleCallback(id);
  }

  const id = window.setTimeout(run, 200);

  return () => window.clearTimeout(id);
}

/**
 * The one way a client view lists its records. A new key aborts the request before it, shows a
 * cached result for that key at once or the placeholder of the old data, and refetches. A failure
 * keeps the data on screen, retries once by itself when it was the network, and again when the
 * browser comes back online. Aborted requests never report an error.
 */
export function useViewRecords<T>({
  enabled = true,
  key,
  load,
  placeholder,
  prefetch,
}: UseViewRecordsProps<T>): ViewRecords<T> {
  const [state, setState] = useState<State<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const cache = useRef(new Map<string, CacheEntry<T>>());
  const latest = useRef({ load, placeholder, prefetch });
  const retried = useRef<string | undefined>(undefined);
  const active = useRef<{ key: string; signal: AbortSignal } | undefined>(undefined);
  const refreshes = useRef(0);
  const edits = useRef(0);

  useEffect(() => {
    latest.current = { load, placeholder, prefetch };
  });

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    const { signal } = controller;
    const cached = fresh(cache.current, key);

    active.current = { key, signal };
    let cancelIdle: (() => void) | undefined;
    let retryTimer: number | undefined;

    setState((current) => {
      const shown =
        cached ??
        (current.data !== undefined && current.key !== key
          ? latest.current.placeholder?.(current.data)
          : current.data);

      return shown === undefined
        ? { key, status: 'loading' }
        : { data: shown, key, status: 'refreshing' };
    });

    latest.current.load(signal).then(
      (data) => {
        if (signal.aborted) return;
        remember(cache.current, key, data);
        retried.current = undefined;
        setState({ data, key, status: 'ready' });

        const neighbours = latest.current.prefetch?.filter(
          (request) => !fresh(cache.current, request.key),
        );

        if (!neighbours?.length) return;

        cancelIdle = onIdle(() => {
          for (const request of neighbours) {
            request.load(signal).then(
              (result) => remember(cache.current, request.key, result),
              () => undefined,
            );
          }
        });
      },
      (error: unknown) => {
        if (isAbort(error, signal)) return;

        const failure = error instanceof Error ? error : new Error(String(error));

        setState((current) => ({ ...current, error: failure, key, status: 'error' }));

        if (isRetryable(failure) && retried.current !== key) {
          retried.current = key;
          retryTimer = window.setTimeout(() => setAttempt((value) => value + 1), VIEW_RETRY_DELAY);
        }
      },
    );

    return () => {
      controller.abort();
      cancelIdle?.();
      window.clearTimeout(retryTimer);
    };
  }, [attempt, enabled, key]);

  const failed = state.status === 'error';

  useEffect(() => {
    if (!failed) return;

    const online = () => setAttempt((value) => value + 1);

    window.addEventListener('online', online);

    return () => window.removeEventListener('online', online);
  }, [failed]);

  const retry = useCallback(() => {
    setState((current) =>
      current.data === undefined ? { key: current.key, status: 'loading' } : current,
    );

    setAttempt((value) => value + 1);
  }, []);

  const refresh = useCallback(() => {
    const current = active.current;

    if (!current || current.signal.aborted) return;

    const token = ++refreshes.current;
    const edited = edits.current;

    latest.current.load(current.signal).then(
      (data) => {
        if (current.signal.aborted || token !== refreshes.current) return;
        if (edited !== edits.current) {
          refresh();

          return;
        }

        remember(cache.current, current.key, data);
        setState((state) => (state.key === current.key ? { ...state, data } : state));
      },
      () => undefined,
    );
  }, []);

  const setData = useCallback((update: (current: T) => T) => {
    edits.current += 1;

    setState((current) => {
      if (current.data === undefined) return current;

      const data = update(current.data);

      if (current.key && cache.current.has(current.key)) remember(cache.current, current.key, data);

      return { ...current, data };
    });
  }, []);

  return {
    data: state.data,
    error: state.error,
    refresh,
    retry,
    setData,
    status: state.status,
  };
}

/**
 * True once `active` has lasted `delay` ms, then held for at least `hold` ms, so a fast load never
 * flashes a skeleton and a shown one never blinks away.
 */
export function useDelayedFlag(active: boolean, delay: number, hold = 0): boolean {
  const [shown, setShown] = useState(false);
  const since = useRef(0);
  const live = useRef(active);

  live.current = active;

  useEffect(() => {
    if (active && !shown) {
      const timer = window.setTimeout(() => {
        if (!live.current) return;
        since.current = Date.now();
        setShown(true);
      }, delay);

      return () => window.clearTimeout(timer);
    }

    if (!active && shown) {
      const timer = window.setTimeout(
        () => setShown(false),
        Math.max(0, hold - (Date.now() - since.current)),
      );

      return () => window.clearTimeout(timer);
    }

    return undefined;
  }, [active, delay, hold, shown]);

  return shown;
}
