'use client';

import { useConfig, useListQuery } from '@payloadcms/ui';
import type { PopulateType, Where } from 'payload';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { BoardColumnStatus } from '../../../board/BoardColumn.js';
import { getPath, setPath } from '../cells.js';
import { buildGroupWhere, getGroupValueKey } from '../groups/keys.js';
import type { ResolvedGroup } from '../groups/resolve.js';
import { findRecords } from '../records/findRecords.js';
import { useLiveRecords } from '../records/useLiveRecords.js';
import {
  isRetryable,
  useViewRecords,
  VIEW_RETRY_DELAY,
  type ViewRecords,
} from '../records/useViewRecords.js';
import { buildViewSearchWhere } from '../records/viewSearch.js';
import type { BoardRow } from './BoardDocumentCard.js';
import { mergeColumnPages } from './data.js';

/** One column's paging: the last page loaded, whether more remain, and its load error. */
export type BoardColumnPaging = { error?: Error; hasMore: boolean; page: number };

/** What the board loads: every column's first page, each column's paging, and the query used. */
export type BoardRecords = {
  columns: Record<string, BoardColumnPaging>;
  /** Which load these records came from, so a page fetched for an older load is dropped. */
  loadId: number;
  rows: BoardRow[];
  where?: Where;
};

export type UseBoardRecordsProps = {
  collectionSlug: string;
  columns: ResolvedGroup[];
  filter?: Record<string, unknown>;
  groupBy: string;
  /** Cards per column page. */
  limit: number;
  /** Runs after changes made elsewhere are applied, such as to refresh the totals. */
  onLiveChange?: () => void;
  /** Runs as each load starts, with the query its columns use, such as to refresh the totals. */
  onLoad?: (where: Where | undefined) => void;
  populate?: PopulateType;
  /** The collection's lexical search index, ORed into search as ranked matches. */
  searchIndex?: string;
};

export type BoardRecordsResult = ViewRecords<BoardRecords> & {
  /** Each column's state for the board, given whether the skeleton is showing. */
  columnStatus: (skeleton: boolean) => Record<string, BoardColumnStatus>;
  /** Loads one column's page: page 1 replaces its cards, later pages append them. */
  fetchColumn: (key: string, page: number) => Promise<void>;
  /**
   * Refetches some columns in parallel, each at the length it has loaded, and applies them in one
   * step, so a moved card never shows in two columns or none while they load and no column drops
   * back to its first page.
   */
  refetchColumns: (keys: string[], movedId?: number | string) => Promise<void>;
  /** No cards loaded and no column failed. */
  isEmpty: boolean;
  removeRow: (id: number | string) => void;
  rows: BoardRow[];
  setRows: (update: (rows: BoardRow[]) => BoardRow[]) => void;
  /** Replaces the card with the same id, or adds it at the end. */
  upsertRow: (doc: BoardRow) => void;
};

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * The board's records through `useViewRecords`: one load fetches every column's first page, so the
 * board has one loading, refreshing and error state, while a column whose own request failed keeps
 * its error to itself. Lazy pages and refetches after a move go through `fetchColumn`.
 */
export function useBoardRecords({
  collectionSlug,
  columns,
  filter,
  groupBy,
  limit,
  onLiveChange,
  onLoad,
  populate,
  searchIndex,
}: UseBoardRecordsProps): BoardRecordsResult {
  const { config, getEntityConfig } = useConfig();
  const { query } = useListQuery();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const api = config.routes.api;
  const [loadingMore, setLoadingMore] = useState<Record<string, boolean>>({});
  const loads = useRef(0);
  const refetches = useRef({ columns: new Map<string, number>(), count: 0 });
  const keys = [...columns.map(({ key }) => key), ''];
  const groupKey = (row: BoardRow) => getGroupValueKey(getPath(row, groupBy));

  const fetchPage = (
    where: Where | undefined,
    key: string,
    page: number,
    signal?: AbortSignal,
    size = limit,
  ) =>
    findRecords<{ docs: BoardRow[]; hasNextPage: boolean }>({
      api,
      collectionSlug,
      query: {
        depth: 1,
        limit: size,
        page,
        populate,
        sort: query.sort,
        where: buildGroupWhere(where, groupBy, columns.find((column) => column.key === key)?.value),
      },
      signal,
    });

  const load = async (signal: AbortSignal): Promise<BoardRecords> => {
    const loadId = ++loads.current;
    const searchWhere = await buildViewSearchWhere({
      apiRoute: api,
      collectionConfig,
      index: searchIndex,
      search: query.search,
      signal,
    });

    const clauses = [filter, query.where, searchWhere].filter(Boolean) as Where[];
    const where = clauses.length > 1 ? { and: clauses } : clauses[0];

    onLoad?.(where);

    const results = await Promise.all(
      keys.map((key) =>
        fetchPage(where, key, 1, signal).then(
          (result) => ({ key, result }),
          (error: unknown) => {
            if (signal.aborted || isAbort(error)) throw error;

            return { error: error instanceof Error ? error : new Error(String(error)), key };
          },
        ),
      ),
    );

    const [firstFailure] = results.filter((item) => 'error' in item);

    if (firstFailure && results.every((item) => 'error' in item)) throw firstFailure.error;

    return {
      columns: Object.fromEntries(
        results.map((item) => [
          item.key,
          'error' in item
            ? { error: item.error, hasMore: false, page: 1 }
            : { hasMore: item.result.hasNextPage, page: 1 },
        ]),
      ),
      loadId,
      rows: results.flatMap((item) => ('result' in item ? item.result.docs : [])),
      where,
    };
  };

  const records = useViewRecords<BoardRecords>({
    key: JSON.stringify([
      collectionSlug,
      filter ?? null,
      query.where ?? null,
      query.search ?? '',
      query.sort ?? '',
      keys,
    ]),
    load,
    placeholder: (previous) => previous,
  });

  const { data, retry, setData } = records;
  const latest = useRef(data);

  latest.current = data;
  const setRows = useCallback(
    (update: (rows: BoardRow[]) => BoardRow[]) =>
      setData((current) => ({ ...current, rows: update(current.rows) })),
    [setData],
  );

  const upsertRow = (doc: BoardRow) =>
    setRows((current) =>
      current.some((row) => row.id === doc.id)
        ? current.map((row) => (row.id === doc.id ? doc : row))
        : [...current, doc],
    );

  const removeRow = (id: number | string) =>
    setRows((current) => current.filter((row) => String(row.id) !== String(id)));

  const fetchColumn = async (key: string, page: number) => {
    const current = latest.current;

    if (!current) return;

    const { loadId } = current;

    if (loadId !== loads.current) {
      if (page === 1) retry();

      return;
    }

    if (page > 1) setLoadingMore((current) => ({ ...current, [key]: true }));

    try {
      const result = await fetchPage(current.where, key, page);
      const inColumn = (row: BoardRow) => result.docs.some(({ id }) => id === row.id);

      setData((current) =>
        current.loadId !== loadId
          ? current
          : {
              ...current,
              columns: { ...current.columns, [key]: { hasMore: result.hasNextPage, page } },
              rows:
                page === 1
                  ? [
                      ...current.rows.filter((row) => groupKey(row) !== key && !inColumn(row)),
                      ...result.docs,
                    ]
                  : [
                      ...current.rows,
                      ...result.docs.filter((doc) => !current.rows.some(({ id }) => id === doc.id)),
                    ],
            },
      );
    } catch (error) {
      if (page === 1) {
        setData((current) =>
          current.loadId !== loadId
            ? current
            : {
                ...current,
                columns: {
                  ...current.columns,
                  [key]: {
                    error: error instanceof Error ? error : new Error(String(error)),
                    hasMore: false,
                    page: 1,
                  },
                },
              },
        );
      }

      throw error;
    } finally {
      if (page > 1) setLoadingMore((current) => ({ ...current, [key]: false }));
    }
  };

  const refetchColumns = async (keys: string[], movedId?: number | string) => {
    const current = latest.current;

    if (!current) return;

    const { loadId } = current;

    if (loadId !== loads.current) {
      retry();

      return;
    }

    const unique = [...new Set(keys)];
    const token = ++refetches.current.count;

    unique.forEach((key) => refetches.current.columns.set(key, token));

    const loaded = (key: string) =>
      current.columns[key]?.error ? 1 : (current.columns[key]?.page ?? 1);

    const fetched = await Promise.all(
      unique.map((key) =>
        fetchPage(current.where, key, 1, undefined, loaded(key) * limit).then(
          (result) => ({ key, result }),
          (error: unknown) => ({
            error: error instanceof Error ? error : new Error(String(error)),
            key,
          }),
        ),
      ),
    );

    const results = fetched.filter(({ key }) => refetches.current.columns.get(key) === token);

    if (!results.length) return;

    const now = latest.current;
    const grown = results.flatMap(({ key }) =>
      now?.loadId === loadId &&
      !now.columns[key]?.error &&
      (now.columns[key]?.page ?? 1) > loaded(key)
        ? [key]
        : [],
    );

    const pages = results.flatMap((item) =>
      'result' in item ? [{ docs: item.result.docs, key: item.key }] : [],
    );

    setData((current) => {
      if (current.loadId !== loadId) return current;

      const kept = (key: string, docs: BoardRow[]) =>
        grown.includes(key)
          ? current.rows.filter(
              (row) => groupKey(row) === key && !docs.some(({ id }) => id === row.id),
            )
          : [];

      return {
        ...current,
        columns: {
          ...current.columns,
          ...Object.fromEntries(
            results.map((item) => [
              item.key,
              'error' in item
                ? { error: item.error, hasMore: false, page: 1 }
                : grown.includes(item.key)
                  ? current.columns[item.key]
                  : { hasMore: item.result.hasNextPage, page: loaded(item.key) },
            ]),
          ),
        },
        rows: mergeColumnPages({
          groupKey,
          movedId,
          pages: pages.map(({ docs, key }) => ({ docs: [...docs, ...kept(key, docs)], key })),
          rows: current.rows,
        }),
      };
    });

    if (grown.length) await refetchColumns(grown, movedId);
  };

  const missed = useRef(false);
  const stale = () => {
    if (latest.current?.loadId === loads.current) return false;

    missed.current = true;

    return true;
  };

  useLiveRecords<BoardRow>({
    apply: ({ docs, missing, removed }) => {
      if (stale()) return;

      const shown = new Map((latest.current?.rows ?? []).map((row) => [String(row.id), row]));
      const touched = [
        ...docs.map(groupKey),
        ...[...docs.map(({ id }) => String(id)), ...missing, ...removed].flatMap((id) => {
          const row = shown.get(id);

          return row ? [groupKey(row)] : [];
        }),
      ].filter((key) => keys.includes(key));

      if (removed.length) {
        setData((current) => ({
          ...current,
          rows: current.rows.filter((row) => !removed.includes(String(row.id))),
        }));
      }

      void (touched.length ? refetchColumns(touched) : Promise.resolve()).finally(() =>
        onLiveChange?.(),
      );
    },
    collectionSlug,
    fetch: async (ids, signal) => {
      const result = await findRecords<{ docs: BoardRow[] }>({
        api,
        collectionSlug,
        query: {
          depth: 0,
          limit: ids.length,
          pagination: false,
          select: setPath(groupBy, true),
          where: { and: [latest.current?.where, { id: { in: ids } }].filter(Boolean) },
        },
        signal,
      });

      return result.docs;
    },
    resync: () => {
      if (!stale()) void refetchColumns(keys).finally(() => onLiveChange?.());
    },
    rows: data?.rows ?? [],
  });

  const catchUp = useRef(refetchColumns);

  catchUp.current = refetchColumns;
  const caughtUpKey = records.status === 'ready' ? data?.loadId : undefined;

  useEffect(() => {
    if (caughtUpKey === undefined || !missed.current) return;

    missed.current = false;
    void catchUp.current(keys).finally(() => onLiveChange?.());
  }, [caughtUpKey]);

  const fetchLatest = useRef(fetchColumn);

  fetchLatest.current = fetchColumn;

  const failed = Object.entries(data?.columns ?? {}).filter(([, column]) => column.error);
  const failedKey = data ? JSON.stringify([data.loadId, failed.map(([key]) => key)]) : '';

  useEffect(() => {
    if (!failed.length) return undefined;

    const again = (key: string) => void fetchLatest.current(key, 1).catch(() => undefined);
    const timers = failed
      .filter(([, column]) => isRetryable(column.error))
      .map(([key]) => window.setTimeout(() => again(key), VIEW_RETRY_DELAY));

    const online = () => failed.forEach(([key]) => again(key));

    window.addEventListener('online', online);

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener('online', online);
    };
  }, [failedKey]);

  const columnStatus = (skeleton: boolean) =>
    Object.fromEntries(
      keys.flatMap((key): [string, BoardColumnStatus][] => {
        if (records.status === 'loading') return [[key, skeleton ? 'loading' : 'pending']];
        if (data?.columns[key]?.error) return [[key, 'error']];
        if (loadingMore[key]) return [[key, 'loading-more']];

        return records.status === 'refreshing' ? [[key, 'refreshing']] : [];
      }),
    );

  const rows = data?.rows ?? [];

  return {
    ...records,
    columnStatus,
    fetchColumn,
    isEmpty: rows.length === 0 && failed.length === 0,
    refetchColumns,
    removeRow,
    rows,
    setRows,
    upsertRow,
  };
}
