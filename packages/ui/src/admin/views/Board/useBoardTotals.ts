'use client';

import type { SummaryOperation } from 'frogbot';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getPath } from '../cells.js';
import {
  adjustGroupCount,
  getGroupValueKey,
  type GroupCountRow,
  toGroupCounts,
} from '../groups/keys.js';

/** Each column's totals by `totalKey`, from the aggregate response, keyed by `getGroupValueKey`. */
export type BoardColumnValues = Record<string, Record<string, number | null | undefined>>;

/** One total a `ColumnTotal` asks for. */
export type BoardTotal = { field: string; op: SummaryOperation };

/** Where a total lives in the aggregate request and in `BoardColumnValues`: `amount:sum`. */
export const totalKey = ({ field, op }: BoardTotal) => `${field}:${op}`;

/** The aggregate body: every column's count, plus each total a `ColumnTotal` registered. */
export function buildBoardTotalsBody({
  groupBy,
  summaries,
  where,
}: {
  groupBy: string;
  summaries: BoardTotal[];
  where: unknown;
}) {
  const values: Record<string, { count: true } | Partial<Record<SummaryOperation, string>>> = {
    count: { count: true },
  };

  for (const total of summaries) {
    values[totalKey(total)] = total.op === 'count' ? { count: true } : { [total.op]: total.field };
  }

  return { depth: 0, draft: true, groupBy, values, ...(where ? { where } : {}) };
}

function toColumnValues(
  rows: { group: Record<string, unknown>; values: Record<string, unknown> }[],
  groupBy: string,
  keys: string[],
): BoardColumnValues {
  const result: BoardColumnValues = {};

  for (const { group, values } of rows) {
    const value = Object.hasOwn(group, groupBy) ? group[groupBy] : getPath(group, groupBy);
    const column = (result[getGroupValueKey(value)] ??= {});

    for (const key of keys) {
      const total = values[key];

      column[key] = typeof total === 'number' ? (column[key] ?? 0) + total : null;
    }
  }

  return result;
}

/**
 * Every column's true total from one aggregate query, with optimistic adjustments, plus the
 * totals `ColumnTotal`s `register`. Totals registered before the first load join its request; later
 * ones refetch once loaded. Each load passes its query to `refresh`, and later refreshes reuse it;
 * `stale` is true until that load's totals arrive. `adjust` moves `delta` cards into a column, so
 * its count, and its sums by the row's values, change at once.
 */
export function useBoardTotals({
  api,
  collectionSlug,
  groupBy,
}: {
  api: string;
  collectionSlug: string;
  groupBy: string;
}) {
  const [summaryKey, setSummaryKey] = useState('');
  const [stale, setStale] = useState(false);
  const [totals, setTotals] = useState<Record<string, number>>();
  const [values, setValues] = useState<BoardColumnValues>();
  const latest = useRef(0);
  const whereRef = useRef<unknown>(undefined);
  const loaded = useRef(false);
  const sentKey = useRef('');
  const registered = useRef(new Map<string, BoardTotal & { count: number }>());
  const registeredKey = () => [...registered.current.keys()].join(',');

  const refresh = useCallback(
    async (scope?: { where: unknown }) => {
      if (scope) {
        whereRef.current = scope.where;
        loaded.current = true;
        setStale(true);
      }

      const request = ++latest.current;
      const summaries = [...registered.current.values()];
      const keys = summaries.map(totalKey);

      sentKey.current = keys.join(',');
      const response = await fetch(`${api}/${collectionSlug}/aggregate`, {
        body: JSON.stringify(buildBoardTotalsBody({ groupBy, summaries, where: whereRef.current })),
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      });

      const result = response.ok
        ? ((await response.json()) as {
            groups: (GroupCountRow & { values: Record<string, unknown> })[];
          })
        : undefined;

      if (request !== latest.current) return;

      setStale(false);
      setTotals(result && toGroupCounts(result.groups, groupBy));
      setValues(result && toColumnValues(result.groups, groupBy, keys));
    },
    [api, collectionSlug, groupBy],
  );

  const adjust = useCallback((key: string, delta: number, row?: Record<string, unknown>) => {
    latest.current += 1;
    setTotals((current) => (current ? adjustGroupCount(current, key, delta) : current));

    if (!row) return;

    setValues((current) => {
      if (!current) return current;

      const column = { ...current[key] };

      for (const total of registered.current.values()) {
        const key = totalKey(total);
        const amount = getPath(row, total.field);

        if (total.op === 'count') column[key] = Math.max(0, (column[key] ?? 0) + delta);
        else if (total.op === 'sum' && typeof amount === 'number') {
          column[key] = (column[key] ?? 0) + amount * delta;
        }
      }

      return { ...current, [key]: column };
    });
  }, []);

  const register = useCallback((field: string, op: SummaryOperation) => {
    const key = totalKey({ field, op });
    const sync = () => setSummaryKey(registeredKey());
    const entry = registered.current.get(key);

    registered.current.set(key, { count: (entry?.count ?? 0) + 1, field, op });
    sync();

    return () => {
      const current = registered.current.get(key);

      if (!current || current.count <= 1) registered.current.delete(key);
      else registered.current.set(key, { ...current, count: current.count - 1 });
      sync();
    };
  }, []);

  useEffect(() => {
    if (loaded.current && registeredKey() !== sentKey.current) {
      void refresh().catch(() => undefined);
    }
  }, [refresh, summaryKey]);

  return { adjust, refresh, register, stale, totals, values };
}
