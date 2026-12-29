'use client';

import type { RecordChange } from 'frogbot';
import { useEffect, useRef } from 'react';

import { whenChangesFree } from '../../../hooks/use-change-hold.js';
import { isNewer } from './state.js';
import { useRecordChanges } from './useRecordChanges.js';

/** How long pushed changes gather before one fetch, so a job saving 20 records costs one request. */
export const LIVE_BATCH_DELAY = 250;

/** What a batch of pushed changes means for a view, once the changed ids are fetched. */
export type LiveRecordsBatch<T> = {
  /** Changed records that match the view's query now, as the view fetches them. */
  docs: T[];
  /** Ids fetched that the view's query no longer returns: filtered out, out of range, no access. */
  missing: string[];
  /** Ids deleted. */
  removed: string[];
};

export type UseLiveRecordsProps<T extends { id: number | string }> = {
  /** Applies a batch to the view's rows. Runs only while no drag or open editor holds changes. */
  apply: (batch: LiveRecordsBatch<T>) => void;
  collectionSlug: string;
  /** Fetches the changed ids with the view's own filter, search, range, depth and populate. */
  fetch: (ids: string[], signal: AbortSignal) => Promise<T[]>;
  /** Refetches what the view shows, keeping loaded pages, after the stream was away. */
  resync: () => void;
  /** The rows on screen, so a change no newer than the row, such as this tab's own save, is skipped. */
  rows: T[];
};

export type UseChangeBatchesProps = {
  /** The collections to hear about. Nothing subscribes while it is empty. */
  collections: string[];
  /** Runs after the stream was away, in place of the changes it missed. */
  resync: (signal: AbortSignal) => Promise<void> | void;
  /** Gets the last change to each record since the batch before. */
  run: (changes: RecordChange[], signal: AbortSignal) => Promise<void> | void;
  /**
   * How long, in ms, a change gathers, or a resync waits when called without one. The change that
   * can wait least sets when its batch runs.
   */
  delay?: (change?: RecordChange) => number;
};

function changesFree(signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const cancel = whenChangesFree(() => resolve(!signal.aborted));

    signal.addEventListener('abort', () => {
      cancel();
      resolve(false);
    });
  });
}

/**
 * Gathers the changes `useRecordChanges` hears, for 250 ms unless `delay` says otherwise, and hands
 * them over in batches: one at a time, never during a drag or while an editor is open, and none once
 * the view goes away.
 */
export function useChangeBatches({
  collections,
  delay = (change) => (change ? LIVE_BATCH_DELAY : 0),
  resync,
  run,
}: UseChangeBatchesProps): void {
  const latest = useRef({ delay, resync, run });
  const queue = useRef(new Map<string, RecordChange>());
  const away = useRef(false);
  const due = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const controller = useRef(new AbortController());
  const key = collections.join(',');

  useEffect(() => {
    latest.current = { delay, resync, run };
  });

  useEffect(() => {
    const current = new AbortController();

    controller.current = current;

    return () => {
      current.abort();
      clearTimeout(timer.current);
      timer.current = undefined;
      away.current = false;
      queue.current.clear();
    };
  }, [key]);

  const flush = async (signal: AbortSignal) => {
    if (!(await changesFree(signal))) return;

    const changes = [...queue.current.values()];

    queue.current.clear();

    if (away.current) {
      away.current = false;
      await latest.current.resync(signal);
    } else if (changes.length) {
      await latest.current.run(changes, signal);
    }
  };

  const flushIn = (wait: number, signal: AbortSignal) => {
    const at = Date.now() + wait;

    if (timer.current !== undefined && due.current <= at) return;

    clearTimeout(timer.current);
    due.current = at;

    timer.current = setTimeout(() => {
      timer.current = undefined;
      chain.current = chain.current.then(() => flush(signal));
    }, wait);
  };

  useRecordChanges({
    collections,
    onChange: (event) => {
      const { signal } = controller.current;
      const { delay } = latest.current;

      if (event.resync) {
        away.current = true;
        flushIn(delay(), signal);

        return;
      }

      event.changes.forEach((change) => queue.current.set(String(change.id), change));
      flushIn(Math.min(...event.changes.map(delay)), signal);
    },
  });
}

/**
 * The one piece every view uses to follow changes made elsewhere: it hears them through
 * `useRecordChanges`, gathers them for 250 ms, skips ones the rows already hold, fetches the rest in
 * one request through the view's own query, and hands the view what to upsert and remove. Nothing
 * applies during a drag or while an editor is open; it waits for the gesture to end.
 */
export function useLiveRecords<T extends { id: number | string }>({
  apply,
  collectionSlug,
  fetch,
  resync,
  rows,
}: UseLiveRecordsProps<T>): void {
  const latest = useRef({ apply, fetch, resync, rows });

  useEffect(() => {
    latest.current = { apply, fetch, resync, rows };
  });

  useChangeBatches({
    collections: [collectionSlug],
    resync: () => latest.current.resync(),
    run: async (changes, signal) => {
      const shown = new Map(latest.current.rows.map((row) => [String(row.id), row]));
      const removed = changes
        .filter(({ operation }) => operation === 'delete')
        .map(({ id }) => String(id));

      const ids = changes
        .filter(
          (change) =>
            change.operation !== 'delete' &&
            isNewer(
              change.updatedAt,
              (shown.get(String(change.id)) as { updatedAt?: unknown } | undefined)?.updatedAt,
            ),
        )
        .map(({ id }) => String(id));

      const docs = ids.length ? await latest.current.fetch(ids, signal).catch(() => undefined) : [];

      if (!docs || !(await changesFree(signal))) return;

      const found = new Set(docs.map(({ id }) => String(id)));

      if (!docs.length && !removed.length && ids.every((id) => !shown.has(id))) return;

      latest.current.apply({ docs, missing: ids.filter((id) => !found.has(id)), removed });
    },
  });
}
