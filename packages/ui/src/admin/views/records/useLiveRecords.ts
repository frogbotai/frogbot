'use client';

import { useConfig } from '@payloadcms/ui';
import { useEffect, useRef } from 'react';

import { whenChangesFree } from '../../../hooks/use-change-hold.js';
import { type RecordChange, useRecordChanges } from '../../../hooks/use-record-changes.js';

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
  enabled?: boolean;
  /** Fetches the changed ids with the view's own filter, search, range, depth and populate. */
  fetch: (ids: string[], signal: AbortSignal) => Promise<T[]>;
  /** Refetches what the view shows, keeping loaded pages, after the stream was away. */
  resync: () => void;
  /** The rows on screen, so a change no newer than the row, such as this tab's own save, is skipped. */
  rows: T[];
};

function isNewer(change: RecordChange, row: { updatedAt?: unknown } | undefined): boolean {
  if (typeof row?.updatedAt !== 'string') return true;

  return Date.parse(change.updatedAt) > Date.parse(row.updatedAt);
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
  enabled = true,
  fetch,
  resync,
  rows,
}: UseLiveRecordsProps<T>): void {
  const { config } = useConfig();
  const latest = useRef({ apply, fetch, resync, rows });
  const queue = useRef(new Map<string, RecordChange>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const controller = useRef(new AbortController());

  useEffect(() => {
    latest.current = { apply, fetch, resync, rows };
  });

  useEffect(() => {
    const current = new AbortController();

    controller.current = current;

    return () => {
      current.abort();
      clearTimeout(timer.current);
      queue.current.clear();
    };
  }, [collectionSlug]);

  const free = (signal: AbortSignal) =>
    new Promise<boolean>((resolve) => {
      const cancel = whenChangesFree(() => resolve(!signal.aborted));

      signal.addEventListener('abort', () => {
        cancel();
        resolve(false);
      });
    });

  const flush = async (signal: AbortSignal) => {
    if (!(await free(signal))) return;

    const changes = [...queue.current.values()];

    queue.current.clear();

    const shown = new Map(latest.current.rows.map((row) => [String(row.id), row]));
    const removed = changes
      .filter(({ operation }) => operation === 'delete')
      .map(({ id }) => String(id));

    const ids = changes
      .filter(
        (change) =>
          change.operation !== 'delete' &&
          isNewer(change, shown.get(String(change.id)) as { updatedAt?: unknown }),
      )
      .map(({ id }) => String(id));

    const docs = ids.length ? await latest.current.fetch(ids, signal).catch(() => undefined) : [];

    if (!docs || !(await free(signal))) return;

    const found = new Set(docs.map(({ id }) => String(id)));

    if (!docs.length && !removed.length && ids.every((id) => !shown.has(id))) return;

    latest.current.apply({ docs, missing: ids.filter((id) => !found.has(id)), removed });
  };

  useRecordChanges({
    api: config.routes.api,
    collections: [collectionSlug],
    enabled,
    onChange: ({ changes, resync }) => {
      const { signal } = controller.current;

      if (resync) {
        queue.current.clear();
        clearTimeout(timer.current);
        timer.current = undefined;

        chain.current = chain.current.then(async () => {
          if (await free(signal)) latest.current.resync();
        });

        return;
      }

      changes.forEach((change) => queue.current.set(String(change.id), change));

      if (timer.current !== undefined) return;

      timer.current = setTimeout(() => {
        timer.current = undefined;
        chain.current = chain.current.then(() => flush(signal));
      }, LIVE_BATCH_DELAY);
    },
  });
}
