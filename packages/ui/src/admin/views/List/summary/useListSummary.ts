'use client';

import { useEffect, useRef, useState } from 'react';

import type { SummaryRequest } from './summary.js';

/** One row of `POST /api/<slug>/aggregate`: the group's values and its totals. */
export type AggregateGroup = { group?: Record<string, unknown>; values?: Record<string, unknown> };

type AggregateResponse = { groups?: AggregateGroup[] };

/**
 * Every column's total from one aggregate request, sent again when the body or the server's
 * `version` of the list (its rows and counts) changes, so a save or an add totals again, but not
 * when only the `page` changed, since totals cover every page. Keeps the last totals while a
 * request is pending; clears them on failure.
 */
export function useListSummary(options: AggregateOptions): Record<string, unknown> | undefined {
  return useAggregateGroups(options)?.[0]?.values;
}

type AggregateOptions = {
  api: string;
  body: SummaryRequest | undefined;
  collectionSlug: string;
  page?: number;
  version?: string;
};

/** The rows of one aggregate request, with `useListSummary`'s caching and failure rules. */
export function useAggregateGroups({
  api,
  body,
  collectionSlug,
  page,
  version,
}: AggregateOptions): AggregateGroup[] | undefined {
  const [values, setValues] = useState<AggregateGroup[]>();
  const key = body ? JSON.stringify(body) : '';
  const shown = useRef<{ key: string; page?: number; settled: boolean }>(undefined);

  useEffect(() => {
    const last = shown.current;

    if (last?.settled && last.key === key && last.page !== page) {
      shown.current = { ...last, page };

      return;
    }

    shown.current = { key, page, settled: false };

    if (!key) {
      setValues(undefined);

      return;
    }

    const controller = new AbortController();

    const load = async () => {
      try {
        const response = await fetch(`${api}/${collectionSlug}/aggregate`, {
          body: key,
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          method: 'POST',
          signal: controller.signal,
        });

        const result = response.ok ? ((await response.json()) as AggregateResponse) : undefined;

        if (controller.signal.aborted) return;
        shown.current = { key, page, settled: true };
        setValues(result?.groups);
      } catch {
        if (!controller.signal.aborted) setValues(undefined);
      }
    };

    void load();

    return () => controller.abort();
  }, [api, collectionSlug, key, page, version]);

  return values;
}
