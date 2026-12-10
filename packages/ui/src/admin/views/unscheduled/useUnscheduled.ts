'use client';

import { useConfig, useListQuery } from '@payloadcms/ui';
import { useCallback, useEffect, useRef, useState } from 'react';

import { findRecords } from '../records/findRecords.js';
import { buildViewSearchWhere } from '../records/viewSearch.js';
import { UNSCHEDULED_PAGE, unscheduledWhere } from './unscheduled.js';

type Page = { docs: Record<string, unknown>[]; hasNextPage?: boolean; totalDocs?: number };

export type UnscheduledState<T> = {
  /** How many undated records match, or undefined before the first load. */
  count?: number;
  hasMore: boolean;
  loading: boolean;
  loadMore: () => void;
  /** Loads the tray again, such as after a record left it or came back. */
  refresh: () => void;
  /** Takes a record out of the tray at once, before the save that schedules it returns. */
  remove: (id: string) => void;
  rows: T[];
};

/**
 * The records a calendar or timeline can't place, because they have no date: the view's filter,
 * the current filters and search, and no `start` (nor `end`, when the view has one). Loads a count
 * and the first 25, then the next 25 after the rows already loaded on `loadMore`, so a row
 * scheduled meanwhile doesn't make one skipped. A change of filters or search drops a page still
 * loading. Off, it loads nothing and counts zero.
 */
export function useUnscheduled<T extends { id: string }>({
  collectionSlug,
  enabled,
  end,
  filter,
  normalize,
  searchIndex,
  sort,
  start,
}: {
  collectionSlug: string;
  /** Off when `start` is required or the person can't change it. */
  enabled: boolean;
  end?: string;
  filter?: Record<string, unknown>;
  normalize: (doc: Record<string, unknown>) => T;
  searchIndex?: string;
  sort?: string;
  start: string;
}): UnscheduledState<T> {
  const { config, getEntityConfig } = useConfig();
  const { query } = useListQuery();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const api = config.routes.api;
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{
    count?: number;
    hasMore: boolean;
    loading: boolean;
    rows: T[];
  }>({ hasMore: false, loading: enabled, rows: [] });

  const normalizeRef = useRef(normalize);
  normalizeRef.current = normalize;
  const whereRef = useRef<Record<string, unknown>>(undefined);
  const pageRef = useRef<AbortController>(undefined);
  const removed = useRef(new Set<string>());
  const key = JSON.stringify([
    collectionSlug,
    enabled,
    end ?? null,
    filter ?? null,
    query.where ?? null,
    query.search ?? '',
    sort ?? null,
    start,
    version,
  ]);

  const fetchPage = useCallback(
    (where: Record<string, unknown>, page: number, signal?: AbortSignal) =>
      findRecords<Page>({
        api,
        collectionSlug,
        query: { depth: 1, limit: UNSCHEDULED_PAGE, page, sort: sort || '-updatedAt', where },
        signal,
      }),
    [api, collectionSlug, sort],
  );

  useEffect(() => {
    pageRef.current?.abort();
    pageRef.current = undefined;
    whereRef.current = undefined;
    removed.current = new Set();

    if (!enabled) {
      setState({ count: 0, hasMore: false, loading: false, rows: [] });

      return;
    }

    const controller = new AbortController();

    setState((current) => ({ ...current, loading: true }));

    void (async () => {
      const searchWhere = await buildViewSearchWhere({
        apiRoute: api,
        collectionConfig,
        index: searchIndex,
        search: query.search,
        signal: controller.signal,
      });

      const where = {
        and: [filter, query.where, searchWhere, unscheduledWhere({ end, start })].filter(Boolean),
      };

      whereRef.current = where;
      const result = await fetchPage(where, 1, controller.signal);

      setState({
        count: result.totalDocs ?? result.docs.length,
        hasMore: Boolean(result.hasNextPage),
        loading: false,
        rows: result.docs.map((doc) => normalizeRef.current(doc)),
      });
    })().catch(() => {
      if (!controller.signal.aborted) setState((current) => ({ ...current, loading: false }));
    });

    return () => controller.abort();
  }, [key]);

  const loadMore = useCallback(() => {
    const where = whereRef.current;
    if (!where || state.loading || !state.hasMore) return;
    const loaded = state.rows.length;
    const first = Math.floor(loaded / UNSCHEDULED_PAGE) + 1;
    const pages = loaded % UNSCHEDULED_PAGE ? [first, first + 1] : [first];
    const controller = new AbortController();

    pageRef.current = controller;
    setState((current) => ({ ...current, loading: true }));

    void Promise.all(pages.map((page) => fetchPage(where, page, controller.signal)))
      .then((results) => {
        if (controller.signal.aborted) return;
        const last = results[results.length - 1];

        setState((current) => {
          const known = new Set(current.rows.map((row) => row.id));
          const added = results
            .flatMap((result) => result.docs)
            .map((doc) => normalizeRef.current(doc))
            .filter((row) => {
              if (known.has(row.id) || removed.current.has(row.id)) return false;
              known.add(row.id);

              return true;
            });

          return {
            ...current,
            hasMore: Boolean(last.hasNextPage),
            loading: false,
            rows: [...current.rows, ...added],
          };
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState((current) => ({ ...current, loading: false }));
      });
  }, [fetchPage, state.hasMore, state.loading, state.rows.length]);

  const remove = useCallback((id: string) => {
    removed.current.add(id);

    setState((current) =>
      current.rows.some((row) => row.id === id)
        ? {
            ...current,
            count: Math.max(0, (current.count ?? 1) - 1),
            rows: current.rows.filter((row) => row.id !== id),
          }
        : current,
    );
  }, []);

  const refresh = useCallback(() => setVersion((current) => current + 1), []);

  return {
    count: state.count,
    hasMore: state.hasMore,
    loading: state.loading,
    loadMore,
    refresh,
    remove,
    rows: state.rows,
  };
}
