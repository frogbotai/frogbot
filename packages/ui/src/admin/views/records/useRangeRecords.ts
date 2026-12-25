'use client';

import { useConfig, useListQuery } from '@payloadcms/ui';
import { useCallback, useEffect, useRef } from 'react';

import { getPath, setPath } from '../cells.js';
import { findRecords } from './findRecords.js';
import { getRangeWhere } from './rangeWhere.js';
import type { SavedDoc } from './saveRecord.js';
import { useLiveRecords } from './useLiveRecords.js';
import { useViewRecords, type ViewRecords } from './useViewRecords.js';
import { buildViewSearchWhere } from './viewSearch.js';

/**
 * A date range a view loads, keyed by what it is, such as `week:2026-09-06`. `visible` is the part
 * on screen when the view loads a padded range; it decides emptiness and where the next record is.
 */
export type RecordRange = {
  end: string;
  key: string;
  start: string;
  visible?: { end: string; start: string };
};

/** What a ranged view loads: its rows, whether the limit cut them, and the next record's date. */
export type RangeRecords<T> = {
  /** When the range is empty with no search or filters: whether the collection has any record. */
  hasAny?: boolean;
  /** When the range is empty with no search or filters: when the next record starts. */
  next?: string;
  rows: T[];
  /** When the limit cut the rows: how many records match the range in all. */
  total?: number;
  truncated: boolean;
};

type Dates = { end?: string; start?: string };

type Dated = Dates & { id: string };

export type UseRangeRecordsProps<T extends Dated> = {
  collectionSlug: string;
  /** The end date's path, when records have one. */
  end?: string;
  /** The view's own fixed filter, ANDed into every load. */
  filter?: Record<string, unknown>;
  limit: number;
  /** Ranges beside the one on screen, loaded at idle time so paging is instant. */
  neighbours?: RecordRange[];
  normalize: (doc: Record<string, unknown>) => T;
  /** The range on screen; nothing loads until it is known, such as before the time zone resolves. */
  range?: RecordRange;
  /** The collection's lexical search index, ORed into search as ranked matches. */
  searchIndex?: string;
  /** The order rows load in, as fields joined by commas with `-` for descending; ties go by `start`. */
  sort?: string;
  /** The start date's path. */
  start: string;
};

export type RangeRecordsResult<T extends Dated> = ViewRecords<RangeRecords<T>> & {
  /** Puts a document a save answered with into its loaded row. */
  applySaved: (doc: SavedDoc) => void;
  /** Whether no loaded row touches the visible range. */
  isEmpty: boolean;
  setRows: (update: (rows: T[]) => T[]) => void;
};

/** Whether a row's dates touch a range, so a range change keeps only what still belongs. */
export function overlaps({ end, start }: Dates, range: { end: string; start: string }): boolean {
  const first = start ? Date.parse(start) : Number.NaN;
  const last = end ? Date.parse(end) : first;

  if (Number.isNaN(first)) return false;

  return (
    first < Date.parse(range.end) && (Number.isNaN(last) ? first : last) >= Date.parse(range.start)
  );
}

/** The records of a calendar or timeline range, through `useViewRecords`, with search applied. */
export function useRangeRecords<T extends Dated>({
  collectionSlug,
  end,
  filter,
  limit,
  neighbours = [],
  normalize,
  range,
  searchIndex,
  sort,
  start,
}: UseRangeRecordsProps<T>): RangeRecordsResult<T> {
  const { config, getEntityConfig } = useConfig();
  const { hasActiveFilters, query } = useListQuery();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const api = config.routes.api;
  const queryKey = JSON.stringify([
    collectionSlug,
    filter ?? null,
    query.where ?? null,
    query.search ?? '',
    sort ?? null,
  ]);

  const fetchDocs = (query: Record<string, unknown>, signal: AbortSignal) =>
    findRecords<{ docs: Record<string, unknown>[]; totalDocs?: number }>({
      api,
      collectionSlug,
      query,
      signal,
    });

  const findNext = async (after: string, signal: AbortSignal) => {
    const result = await fetchDocs(
      {
        depth: 0,
        limit: 1,
        select: setPath(start, true),
        sort: start,
        where: { and: [filter, { [start]: { greater_than_equal: after } }].filter(Boolean) },
      },
      signal,
    ).catch(() => undefined);

    const value = result?.docs[0] ? getPath(result.docs[0], start) : undefined;

    if (typeof value === 'string') return { hasAny: true, next: value };

    const any = await fetchDocs({ depth: 0, limit: 1, select: { id: true } }, signal)
      .then((found) => found.docs.length > 0)
      .catch(() => true);

    return { hasAny: any, next: undefined };
  };

  const countRange = (where: Record<string, unknown>, signal: AbortSignal) =>
    fetchDocs({ depth: 0, limit: 1, select: { id: true }, where }, signal)
      .then((found) => found.totalDocs)
      .catch(() => undefined);

  const rangeQuery = async (target: RecordRange, signal: AbortSignal) => {
    const searchWhere = await buildViewSearchWhere({
      apiRoute: api,
      collectionConfig,
      index: searchIndex,
      search: query.search,
      signal,
    });

    return {
      searchWhere,
      where: {
        and: [
          filter,
          query.where,
          getRangeWhere({ end, range: target, start }),
          searchWhere,
        ].filter(Boolean),
      },
    };
  };

  const loadRange =
    (target: RecordRange, prefetching = false) =>
    async (signal: AbortSignal): Promise<RangeRecords<T>> => {
      const { searchWhere, where } = await rangeQuery(target, signal);
      const result = await fetchDocs(
        {
          depth: 1,
          limit,
          pagination: false,
          sort:
            sort && !sort.split(',').some((key) => key.replace(/^-/, '') === start)
              ? `${sort},${start}`
              : sort,
          where,
        },
        signal,
      );

      const rows = result.docs.map(normalize);
      const shown = target.visible ?? target;
      const quiet = !searchWhere && !hasActiveFilters;
      const empty = !rows.some((row) => overlaps(row, shown));

      const truncated =
        (result.totalDocs ?? result.docs.length) > result.docs.length ||
        result.docs.length >= limit;

      return {
        ...(empty && quiet && !prefetching ? await findNext(shown.end, signal) : {}),
        rows,
        ...(truncated && !prefetching ? { total: await countRange(where, signal) } : {}),
        truncated,
      };
    };

  const viewKey = `${range?.key ?? ''}|${queryKey}`;
  const records = useViewRecords<RangeRecords<T>>({
    enabled: Boolean(range),
    key: viewKey,
    load: (signal) =>
      range ? loadRange(range)(signal) : Promise.resolve({ rows: [], truncated: false }),
    placeholder: ({ rows }) => {
      const kept = range ? rows.filter((row) => overlaps(row, range)) : [];

      return kept.length ? { rows: kept, truncated: false } : undefined;
    },
    prefetch: neighbours.map((item) => ({
      key: `${item.key}|${queryKey}`,
      load: loadRange(item, true),
    })),
  });

  const { refresh, setData, status } = records;
  const setRows = useCallback(
    (update: (rows: T[]) => T[]) =>
      setData((current) => ({ ...current, rows: update(current.rows) })),
    [setData],
  );

  const applySaved = (doc: SavedDoc) => {
    const saved = normalize(doc);

    setRows((current) => current.map((row) => (row.id === saved.id ? { ...row, ...saved } : row)));
  };

  const shownKey = useRef({ key: viewKey, ready: status === 'ready' });
  const fetchedFor = useRef<string | undefined>(undefined);
  const missed = useRef(false);

  shownKey.current = { key: viewKey, ready: status === 'ready' };

  const stale = () => {
    const fetched = fetchedFor.current;

    fetchedFor.current = undefined;

    if (shownKey.current.ready && (fetched ?? shownKey.current.key) === shownKey.current.key) {
      return false;
    }

    missed.current = true;

    return true;
  };

  const caughtUpKey = status === 'ready' ? viewKey : undefined;

  useEffect(() => {
    if (caughtUpKey === undefined || !missed.current) return;

    missed.current = false;
    refresh();
  }, [caughtUpKey, refresh]);

  useLiveRecords<T>({
    apply: ({ docs, missing, removed }) => {
      if (stale()) {
        if (shownKey.current.ready) {
          missed.current = false;
          refresh();
        }

        return;
      }

      setRows((current) => {
        const gone = new Set([...missing, ...removed]);
        const fresh = new Map(docs.map((doc) => [doc.id, doc]));
        const kept = current
          .filter((row) => !gone.has(row.id))
          .map((row) => fresh.get(row.id) ?? row);

        return [...kept, ...docs.filter((doc) => !current.some((row) => row.id === doc.id))];
      });
    },
    collectionSlug,
    fetch: async (ids, signal) => {
      fetchedFor.current = viewKey;

      if (!range) return [];

      const { where } = await rangeQuery(range, signal);
      const result = await fetchDocs(
        {
          depth: 1,
          limit: ids.length,
          pagination: false,
          where: { and: [where, { id: { in: ids } }] },
        },
        signal,
      );

      return result.docs.map(normalize);
    },
    resync: () => {
      if (!stale()) refresh();
    },
    rows: records.data?.rows ?? [],
  });

  const shown = range ? (range.visible ?? range) : undefined;
  const isEmpty = !shown || !(records.data?.rows ?? []).some((row) => overlaps(row, shown));

  return { ...records, applySaved, isEmpty, setRows };
}
