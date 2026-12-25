'use client';

import { useConfig, useListQuery, useLocale } from '@payloadcms/ui';
import type { RecordChange } from 'frogbot';
import type { Column, Where } from 'payload';
import { unflatten } from 'payload/shared';
import { useRef, useState } from 'react';

import { useRecordPanelEvents } from '../panel/recordPanelContext.client.js';
import { findRecords } from '../records/findRecords.js';
import { isNewer } from '../records/state.js';
import { useChangeBatches } from '../records/useLiveRecords.js';
import { useLiveRefresh } from '../records/useLiveRefresh.js';

/** The longest a tab waits, at random, so everyone on one list doesn't ask the server at once. */
export const LIVE_LIST_SPREAD = 1000;

type Page = { docs: Record<string, unknown>[]; totalDocs: number };

const isNews = (change: RecordChange, row: { updatedAt?: unknown } | undefined) =>
  change.operation === 'delete' || isNewer(change.updatedAt, row?.updatedAt);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function samePage(page: Page, shown: Page | undefined): boolean {
  return (
    page.totalDocs === shown?.totalDocs &&
    page.docs.length === shown.docs.length &&
    page.docs.every((doc, index) =>
      Object.entries(doc).every(([key, value]) => same(value, shown.docs[index][key])),
    )
  );
}

/**
 * Keeps the server-rendered list current. A save in the record panel, or a newer one made elsewhere
 * to a record on the page, renders the list again. Any other change first asks for the page's own
 * rows and count, and renders only when a shown value, the order or the count differs, or no answer
 * came. Returns how many times it heard something new, so the totals, which cover every page, can
 * count again.
 */
export function useLiveList({
  collectionSlug,
  columns,
  where,
}: {
  collectionSlug: string;
  columns: Column[];
  /** The filter the server listed with, or `false` to render again for every change. */
  where: false | undefined | Where;
}): number {
  const { config } = useConfig();
  const { data, query } = useListQuery();
  const locale = useLocale();
  const refresh = useLiveRefresh();
  const shown = useRef<Page>(undefined);
  const saved = useRef(new Map<string, Record<string, unknown>>());
  const [heard, setHeard] = useState(0);

  shown.current = data;

  const ask = async (signal: AbortSignal): Promise<Page | undefined> => {
    if (where === false || !data?.docs.length) return undefined;

    const paths = columns.filter(({ active }) => active).map(({ accessor }) => accessor);

    return findRecords<Page>({
      api: config.routes.api,
      collectionSlug,
      query: {
        depth: 0,
        draft: true,
        limit: data.limit,
        page: data.page,
        select: unflatten(Object.fromEntries([...paths, 'updatedAt'].map((path) => [path, true]))),
        sort: query.sort,
        where,
        ...(config.localization ? { 'fallback-locale': 'null', locale: locale?.code } : {}),
      },
      signal,
    }).catch(() => undefined);
  };

  const follow = async (signal: AbortSignal, changes: RecordChange[] = []) => {
    const rows = new Map(shown.current?.docs.map((doc) => [String(doc.id), doc]));
    const unseen = changes.filter((change) => isNews(change, rows.get(String(change.id))));

    if (changes.length && !unseen.length) return;

    const onPage = unseen.filter(({ id }) => rows.has(String(id)));

    if (!onPage.length) {
      await new Promise((resolve) => setTimeout(resolve, Math.random() * LIVE_LIST_SPREAD));

      if (signal.aborted) return;
    }

    setHeard((count) => count + 1);

    if (onPage.length) {
      if (onPage.some((change) => isNews(change, saved.current.get(String(change.id))))) refresh();

      return;
    }

    const page = await ask(signal);

    if (!signal.aborted && !(page && samePage(page, shown.current))) refresh();
  };

  useRecordPanelEvents((event) => {
    if (event.type === 'closed') return;

    if (event.type === 'saved') saved.current.set(String(event.doc.id), event.doc);

    refresh();
  });

  useChangeBatches({
    collections: [collectionSlug],
    resync: (signal) => follow(signal),
    run: (changes, signal) => follow(signal, changes),
  });

  return heard;
}
