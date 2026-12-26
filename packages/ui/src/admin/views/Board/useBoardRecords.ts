'use client';

import { useConfig, useListQuery } from '@payloadcms/ui';
import type { PopulateType, Where } from 'payload';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { BoardColumnStatus } from '../../../board/BoardColumn.js';
import { getPath, setPath } from '../cells.js';
import { buildGroupWhere, getGroupValueKey } from '../groups/keys.js';
import type { ResolvedGroup } from '../groups/resolve.js';
import { findRecords } from '../records/findRecords.js';
import { type LiveRecordsBatch, useLiveRecords } from '../records/useLiveRecords.js';
import {
  isRetryable,
  useViewRecords,
  VIEW_RETRY_DELAY,
  type ViewRecords,
} from '../records/useViewRecords.js';
import { buildViewSearchWhere } from '../records/viewSearch.js';
import type { BoardRow } from './BoardDocumentCard.js';
import {
  type BoardColumnPaging,
  type ColumnPage,
  type ColumnResult,
  isAborted,
  settleColumn,
  toPaging,
  untilFirstCards,
} from './columnPages.js';
import { findShortColumns, keepNewer, mergeColumnPages } from './data.js';

/** What the board has loaded: its cards, each loaded column's paging, and the query used. */
export type BoardRecords = {
  /** A column that hasn't loaded yet has no entry. */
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
  /**
   * The columns on screen or beside it, the only ones that load. With no board drawn it gives
   * `undefined`, and the last ones it gave load.
   */
  near: () => string[] | undefined;
  /** Runs after changes made elsewhere are applied, such as to refresh the totals. */
  onLiveChange?: () => void;
  /** Runs as each load starts, with the query its columns use, such as to refresh the totals. */
  onLoad?: (where: Where | undefined) => void;
  populate?: PopulateType;
  /** The collection's lexical search index, ORed into search as ranked matches. */
  searchIndex?: string;
  /** Every column's count, so a board whose loaded columns are empty isn't called empty. */
  totals?: Record<string, number>;
};

export type BoardRecordsResult = ViewRecords<BoardRecords> & {
  /** Each column's state for the board, given whether the skeleton is showing. */
  columnStatus: (skeleton: boolean) => Record<string, BoardColumnStatus>;
  /** Loads one column's page: page 1 replaces its cards, later pages append them. */
  fetchColumn: (key: string, page: number) => Promise<void>;
  /**
   * The first card of a column other than `exceptId`, or `undefined` when there is none. Asked for
   * when the column hasn't loaded, and rejects when that request fails.
   */
  findFirst: (key: string, exceptId: number | string) => Promise<BoardRow | undefined>;
  /** Loads the columns near the screen that haven't loaded, or failed and have come back near. */
  openColumns: () => void;
  /**
   * Refetches some columns in parallel, each at the length it has loaded, and applies them in one
   * step, so a moved card never shows in two columns or none while they load and no column drops
   * back to its first page.
   */
  refetchColumns: (keys: string[], movedId?: number | string) => Promise<void>;
  /** No column has cards and none failed. */
  isEmpty: boolean;
  removeRow: (id: number | string) => void;
  rows: BoardRow[];
  setRows: (update: (rows: BoardRow[]) => BoardRow[]) => void;
  /** Replaces the card with the same id, or adds it at the end. */
  upsertRow: (doc: BoardRow) => void;
};

/**
 * The board's records through `useViewRecords`: a load fetches the first page of the columns near
 * the screen, so the board has one loading, refreshing and error state, while a column whose own
 * request failed keeps its error to itself. The first load shows each column as it answers; a new
 * query swaps them in one step. A column whose request was on its way when a change was heard loads
 * once more. Other columns load through `openColumns` as they come near, later
 * pages through `fetchColumn`, and changed columns through `refetchColumns`.
 */
export function useBoardRecords({
  collectionSlug,
  columns,
  filter,
  groupBy,
  limit,
  near,
  onLiveChange,
  onLoad,
  populate,
  searchIndex,
  totals,
}: UseBoardRecordsProps): BoardRecordsResult {
  const { config, getEntityConfig } = useConfig();
  const { query } = useListQuery();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const api = config.routes.api;
  const [loadingMore, setLoadingMore] = useState<Record<string, boolean>>({});
  const loads = useRef(0);
  const [opened, setOpened] = useState<ReadonlySet<string>>();
  const opening = useRef<{
    outdated: Set<string>;
    refetching: Map<string, number>;
    requests: Map<string, Promise<ColumnResult>>;
    signal?: AbortSignal;
  }>({ outdated: new Set(), refetching: new Map(), requests: new Map() });

  const lastNear = useRef<string[]>([]);
  const latest = useRef<BoardRecords | undefined>(undefined);
  const refetches = useRef(0);
  const keys = [...columns.map(({ key }) => key), ''];
  const groupKey = (row: BoardRow) => getGroupValueKey(getPath(row, groupBy));

  const fetchPage = (
    where: Where | undefined,
    key: string,
    page: number,
    signal?: AbortSignal,
    size = limit,
  ) =>
    findRecords<ColumnPage>({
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

  const nearKeys = () => {
    const found = near() ?? lastNear.current;

    return keys.filter((key) => key === '' || found.includes(key));
  };

  const open = (where: Where | undefined, wanted: string[]) => {
    const { requests, signal } = opening.current;

    for (const key of wanted) {
      requests.set(key, settleColumn(key, fetchPage(where, key, 1, signal)));
    }

    setOpened(new Set(requests.keys()));

    return wanted.map((key) => requests.get(key)!);
  };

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

    opening.current = {
      outdated: new Set(),
      refetching: new Map(),
      requests: new Map(),
      signal,
    };

    lastNear.current = nearKeys();

    const requests = open(where, lastNear.current);
    const results = await (latest.current ? Promise.all(requests) : untilFirstCards(requests));

    const [firstFailure] = results.filter((item) => 'error' in item);

    if (firstFailure && results.every((item) => 'error' in item)) throw firstFailure.error;

    return {
      columns: Object.fromEntries(results.map((item) => [item.key, toPaging(item)])),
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
    if (page === 1) return refetchColumns([key]);

    const current = latest.current;

    if (!current || current.loadId !== loads.current) return;

    const { loadId } = current;

    setLoadingMore((current) => ({ ...current, [key]: true }));

    try {
      const result = await fetchPage(current.where, key, page);

      setData((current) =>
        current.loadId !== loadId
          ? current
          : {
              ...current,
              columns: { ...current.columns, [key]: { hasMore: result.hasNextPage, page } },
              rows: [
                ...current.rows,
                ...result.docs.filter((doc) => !current.rows.some(({ id }) => id === doc.id)),
              ],
            },
      );
    } finally {
      setLoadingMore((current) => ({ ...current, [key]: false }));
    }
  };

  const refetchColumns = async (
    keys: string[],
    movedId?: number | string,
    request?: Promise<ColumnResult>,
  ) => {
    const current = latest.current;

    if (!current) return;

    const { loadId } = current;

    if (loadId !== loads.current) {
      retry();

      return;
    }

    const unique = [...new Set(keys)];
    const { outdated, refetching } = opening.current;
    const token = ++refetches.current;

    unique.forEach((key) => {
      refetching.set(key, token);
      outdated.delete(key);
    });

    const loaded = (key: string) =>
      current.columns[key]?.error ? 1 : (current.columns[key]?.page ?? 1);

    const before = current.rows.filter((row) => unique.includes(groupKey(row)));
    const fetched = await Promise.all(
      request
        ? [request]
        : unique.map((key) =>
            settleColumn(key, fetchPage(current.where, key, 1, undefined, loaded(key) * limit)),
          ),
    );

    const newest = fetched.filter(({ key }) => refetching.get(key) === token);
    const results = newest.filter((item) => !isAborted(item));

    newest.forEach(({ key }) => refetching.delete(key));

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

      const placedSince = (row: BoardRow) => request && !before.some(({ id }) => id === row.id);
      const kept = (key: string, docs: BoardRow[]) =>
        current.rows.filter(
          (row) =>
            groupKey(row) === key &&
            (grown.includes(key) || placedSince(row)) &&
            !docs.some(({ id }) => id === row.id),
        );

      return {
        ...current,
        columns: {
          ...current.columns,
          ...Object.fromEntries(
            results.map((item) => [
              item.key,
              'result' in item && grown.includes(item.key)
                ? current.columns[item.key]
                : toPaging(item, loaded(item.key)),
            ]),
          ),
        },
        rows: mergeColumnPages({
          groupKey,
          movedId,
          pages: pages.map(({ docs, key }) => ({
            docs: [
              ...keepNewer(docs, current.rows).filter(
                (row) => docs.includes(row) || groupKey(row) === key,
              ),
              ...kept(key, docs),
            ],
            key,
          })),
          rows: current.rows,
        }),
      };
    });

    const short = findShortColumns({ groupKey, pages, rows: now?.rows ?? [] }).filter(
      (key) => now?.columns[key]?.hasMore && !unique.includes(key),
    );

    const again = results
      .map(({ key }) => key)
      .filter((key) => grown.includes(key) || outdated.has(key))
      .concat(short);

    if (again.length) await refetchColumns(again, movedId);
  };

  const openColumns = () => {
    const current = latest.current;

    if (!current || current.loadId !== loads.current) return;

    const near = nearKeys();
    const wanted = near.filter(
      (key) =>
        !opening.current.refetching.has(key) &&
        (current.columns[key]?.error ? !lastNear.current.includes(key) : !isOpen(key)),
    );

    lastNear.current = near;

    if (!wanted.length) return;

    open(current.where, wanted).forEach(
      (request, index) => void refetchColumns([wanted[index]], undefined, request),
    );
  };

  useEffect(() => {
    if (!data || data.loadId !== loads.current) return;

    opening.current.requests.forEach((request, key) => {
      if (!data.columns[key]) void refetchColumns([key], undefined, request);
    });

    openColumns();
  }, [data?.loadId]);

  const findFirst = async (key: string, exceptId: number | string) => {
    const column = latest.current?.columns[key];
    const isOther = (row: BoardRow) => row.id !== exceptId;

    if (column && !column.error) {
      return latest.current?.rows.find((row) => groupKey(row) === key && isOther(row));
    }

    const page = await fetchPage(latest.current?.where, key, 1, undefined, 2);

    return page.docs.find(isOther);
  };

  const isOpen = (key: string) =>
    Boolean(latest.current?.columns[key]) ||
    opening.current.refetching.has(key) ||
    opening.current.requests.has(key);

  const isFirstLoad = (key: string) =>
    !latest.current?.columns[key] && opening.current.refetching.has(key);

  const missed = useRef(false);
  const stale = () => {
    if (latest.current?.loadId === loads.current) return false;

    missed.current = true;

    return true;
  };

  const applyChanges = ({ docs, missing, removed }: LiveRecordsBatch<BoardRow>) => {
    if (stale()) return;

    const shown = new Map((latest.current?.rows ?? []).map((row) => [String(row.id), row]));
    const touched = [
      ...docs.map(groupKey),
      ...[...docs.map(({ id }) => String(id)), ...missing, ...removed].flatMap((id) => {
        const row = shown.get(id);

        return row ? [groupKey(row)] : [];
      }),
    ].filter((key) => keys.includes(key) && isOpen(key) && !isFirstLoad(key));

    for (const key of opening.current.refetching.keys()) opening.current.outdated.add(key);

    if (removed.length) {
      setData((current) => ({
        ...current,
        rows: current.rows.filter((row) => !removed.includes(String(row.id))),
      }));
    }

    void (touched.length ? refetchColumns(touched) : Promise.resolve()).finally(() =>
      onLiveChange?.(),
    );
  };

  useLiveRecords<BoardRow>({
    apply: applyChanges,
    collectionSlug,
    fetch: async (ids, signal) => {
      const shown = new Set(latest.current?.rows.map(({ id }) => String(id)));
      const hasAll = keys.every((key) => latest.current?.columns[key]?.hasMore === false);
      const isUnseen = !hasAll && !ids.some((id) => shown.has(id));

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

      if (isUnseen && !result.docs.length) applyChanges({ docs: [], missing: ids, removed: [] });

      return result.docs;
    },
    resync: () => {
      if (!stale()) void refetchColumns(keys.filter(isOpen)).finally(() => onLiveChange?.());
    },
    rows: data?.rows ?? [],
  });

  const catchUp = useRef(refetchColumns);

  catchUp.current = refetchColumns;
  const caughtUpKey = records.status === 'ready' ? data?.loadId : undefined;

  useEffect(() => {
    if (caughtUpKey === undefined || !missed.current) return;

    missed.current = false;
    void catchUp.current(keys.filter(isOpen)).finally(() => onLiveChange?.());
  }, [caughtUpKey]);

  const fetchLatest = useRef(fetchColumn);

  fetchLatest.current = fetchColumn;

  const failed = Object.entries(data?.columns ?? {}).filter(([, column]) => column.error);
  const failedKey = data ? JSON.stringify([data.loadId, failed.map(([key]) => key)]) : '';

  useEffect(() => {
    if (!failed.length) return undefined;

    const again = (key: string) => void fetchLatest.current(key, 1).catch(() => undefined);
    const failedNear = () => failed.filter(([key]) => nearKeys().includes(key));
    const timers = failedNear()
      .filter(([, column]) => isRetryable(column.error))
      .map(([key]) => window.setTimeout(() => again(key), VIEW_RETRY_DELAY));

    const online = () => failedNear().forEach(([key]) => again(key));

    window.addEventListener('online', online);

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener('online', online);
    };
  }, [failedKey]);

  const columnStatus = (skeleton: boolean) =>
    Object.fromEntries(
      keys.flatMap((key): [string, BoardColumnStatus][] => {
        const column = data?.columns[key];

        if (!column) {
          const shows = records.status === 'ready' || (records.status === 'loading' && skeleton);

          return [[key, shows && opened?.has(key) !== false ? 'loading' : 'pending']];
        }

        if (column.error) return [[key, 'error']];
        if (loadingMore[key]) return [[key, 'loading-more']];

        return records.status === 'refreshing' ? [[key, 'refreshing']] : [];
      }),
    );

  const rows = data?.rows ?? [];
  const mayHaveCards = keys.some((key) => (totals ? totals[key] : !data?.columns[key]));

  return {
    ...records,
    columnStatus,
    fetchColumn,
    findFirst,
    isEmpty: rows.length === 0 && failed.length === 0 && !mayHaveCards,
    openColumns,
    refetchColumns,
    removeRow,
    rows,
    setRows,
    upsertRow,
  };
}
