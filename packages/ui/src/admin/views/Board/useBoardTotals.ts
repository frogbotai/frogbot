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

/** Each column's totals by field, from the aggregate response, keyed by `getGroupValueKey`. */
export type BoardColumnValues = Record<string, Record<string, number | null | undefined>>;

/** The aggregate body: every column's count, plus each total a `ColumnTotal` registered. */
export function buildBoardTotalsBody({
  groupBy,
  summaries,
  where,
}: {
  groupBy: string;
  summaries: Record<string, SummaryOperation>;
  where: unknown;
}) {
  const values: Record<string, { count: true } | Partial<Record<SummaryOperation, string>>> = {
    count: { count: true },
  };

  for (const [field, op] of Object.entries(summaries)) {
    if (field !== 'count') values[field] = op === 'count' ? { count: true } : { [op]: field };
  }

  return { depth: 0, draft: true, groupBy, values, ...(where ? { where } : {}) };
}

function toColumnValues(
  rows: { group: Record<string, unknown>; values: Record<string, unknown> }[],
  groupBy: string,
  fields: string[],
): BoardColumnValues {
  const result: BoardColumnValues = {};

  for (const { group, values } of rows) {
    const value = Object.hasOwn(group, groupBy) ? group[groupBy] : getPath(group, groupBy);
    const key = getGroupValueKey(value);
    const column = (result[key] ??= {});

    for (const field of fields) {
      const total = values[field];

      column[field] = typeof total === 'number' ? (column[field] ?? 0) + total : null;
    }
  }

  return result;
}

/**
 * Every column's true total from one aggregate query, with optimistic adjustments, plus the
 * totals `ColumnTotal`s `register`, which refetch as they change. `refresh` takes the query a new
 * load uses, ahead of the `where` the next render passes. `adjust` moves `delta` cards into a
 * column, so its count, and its sums by the row's values, change at once.
 */
export function useBoardTotals({
  api,
  collectionSlug,
  groupBy,
  where,
}: {
  api: string;
  collectionSlug: string;
  groupBy: string;
  where: unknown;
}) {
  const [summaries, setSummaries] = useState<Record<string, SummaryOperation>>({});
  const [totals, setTotals] = useState<Record<string, number>>();
  const [values, setValues] = useState<BoardColumnValues>();
  const latest = useRef(0);
  const whereRef = useRef(where);
  const summariesRef = useRef(summaries);

  useEffect(() => {
    whereRef.current = where;
    summariesRef.current = summaries;
  });

  const refresh = useCallback(
    async (scope?: { where: unknown }) => {
      if (scope) whereRef.current = scope.where;
      const request = ++latest.current;
      const fields = Object.keys(summariesRef.current);
      const response = await fetch(`${api}/${collectionSlug}/aggregate`, {
        body: JSON.stringify(
          buildBoardTotalsBody({
            groupBy,
            summaries: summariesRef.current,
            where: whereRef.current,
          }),
        ),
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

      setTotals(result && toGroupCounts(result.groups, groupBy));
      setValues(result && toColumnValues(result.groups, groupBy, fields));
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

      for (const [field, op] of Object.entries(summariesRef.current)) {
        const amount = getPath(row, field);

        if (op === 'count') column[field] = Math.max(0, (column[field] ?? 0) + delta);
        else if (op === 'sum' && typeof amount === 'number') {
          column[field] = (column[field] ?? 0) + amount * delta;
        }
      }

      return { ...current, [key]: column };
    });
  }, []);

  const registered = useRef(new Map<string, { count: number; op: SummaryOperation }>());
  const register = useCallback((field: string, op: SummaryOperation) => {
    const sync = () =>
      setSummaries(
        Object.fromEntries([...registered.current].map(([path, entry]) => [path, entry.op])),
      );

    const entry = registered.current.get(field);

    registered.current.set(field, { count: (entry?.count ?? 0) + 1, op });
    sync();

    return () => {
      const current = registered.current.get(field);

      if (!current || current.count <= 1) registered.current.delete(field);
      else registered.current.set(field, { ...current, count: current.count - 1 });
      sync();
    };
  }, []);

  const summaryKey = JSON.stringify(summaries);

  useEffect(() => {
    if (summaryKey !== '{}') void refresh().catch(() => undefined);
  }, [refresh, summaryKey]);

  return { adjust, refresh, register, totals, values };
}
