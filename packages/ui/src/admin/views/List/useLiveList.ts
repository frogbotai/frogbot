'use client';

import { useConfig, useListQuery, useLocale } from '@payloadcms/ui';
import type { RecordChange } from 'frogbot';
import type { Column, Where } from 'payload';
import { unflatten } from 'payload/shared';
import { useEffect, useRef, useState } from 'react';

import { useRecordPanelEvents } from '../panel/recordPanelContext.client.js';
import { findRecords } from '../records/findRecords.js';
import { pendingSaves } from '../records/saveRecord.js';
import { isNewer } from '../records/state.js';
import { LIVE_BATCH_DELAY, useChangeBatches } from '../records/useLiveRecords.js';
import {
  LIVE_REFRESH_INTERVAL,
  refreshSettled,
  useLiveRefresh,
} from '../records/useLiveRefresh.js';

const ANSWER_LIMIT = 10_000;

type Page = { docs: Record<string, unknown>[]; totalDocs: number };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function samePage(page: Page, shown: Page, columns: Column[]): boolean {
  const fields = columns
    .filter(({ active }) => active)
    .map(({ accessor }) => accessor.split('.')[0]);

  return (
    page.totalDocs === shown.totalDocs &&
    page.docs.length === shown.docs.length &&
    page.docs.every((doc, index) =>
      [...new Set([...Object.keys(doc), ...fields])].every((key) =>
        same(doc[key], shown.docs[index][key]),
      ),
    )
  );
}

/**
 * Keeps the server-rendered list current. Whatever it hears is compared with the page once no
 * refresh is waiting or running. A save the page already shows is skipped, and a delete or newer
 * save of a record on the page renders the list again. Anything else asks for the page's own rows
 * and count, and renders only when a shown value, the order or the count differs, or no answer
 * came. It asks at most once a second, as the list renders, so a change waits no longer to be
 * asked about than it would to be rendered. A page that lands after a question may have been read
 * before the change, so it is asked about too. Returns how many times it heard of a record off the
 * page, so the totals, which cover every page, can count again.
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
  const [heard, setHeard] = useState(0);
  const shown = { collectionSlug, columns, config, data, locale, query, where };
  const latest = useRef(shown);
  const view = useRef<AbortController>(undefined);
  const question = useRef<AbortController>(undefined);
  const asking = useRef(false);
  const again = useRef(false);
  const uncovered = useRef(false);
  const lastAsked = useRef(0);

  const findRow = (id: number | string) =>
    latest.current.data?.docs.find((doc) => String(doc.id) === String(id));

  const isShown = (id: number | string, updatedAt: unknown) =>
    typeof updatedAt === 'string' &&
    Date.parse(updatedAt) === Date.parse(String(findRow(id)?.updatedAt));

  const mustRender = ({ id, operation, updatedAt }: RecordChange) => {
    const row = findRow(id);

    return Boolean(row) && (operation === 'delete' || isNewer(updatedAt, row?.updatedAt));
  };

  const render = () => {
    again.current = false;
    uncovered.current = false;
    question.current?.abort();
    question.current = undefined;
    refresh();
  };

  const ask = async (signal: AbortSignal): Promise<Page | undefined> => {
    const { collectionSlug, columns, config, data, locale, query, where } = latest.current;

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

  const compare = async () => {
    const controller = new AbortController();
    const limit = setTimeout(() => controller.abort(), ANSWER_LIMIT);
    const { columns, data } = latest.current;

    question.current = controller;
    lastAsked.current = Date.now();

    const page = await ask(controller.signal);

    clearTimeout(limit);
    await refreshSettled();

    if (question.current !== controller || latest.current.data !== data) return;
    if (!page || !data || !samePage(page, data, columns)) render();
  };

  const check = async () => {
    const closed = view.current?.signal;

    again.current = true;
    uncovered.current = true;

    if (asking.current) return;

    asking.current = true;

    while (again.current && !closed?.aborted) {
      await refreshSettled();

      if (!again.current || closed?.aborted) break;

      again.current = false;
      await compare();
    }

    asking.current = false;
  };

  const hearOffPage = () => {
    setHeard((count) => count + 1);
    void check();
  };

  useEffect(() => {
    latest.current = shown;
  });

  useEffect(() => {
    const controller = new AbortController();

    view.current = controller;

    return () => {
      controller.abort();
      question.current?.abort();
      question.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (uncovered.current) void check();
  }, [data]);

  useRecordPanelEvents((event) => {
    if (event.type === 'closed') return;

    void refreshSettled().then(() => {
      if (event.type === 'saved' && isShown(event.doc.id, event.doc.updatedAt)) return;

      render();
    });
  });

  useChangeBatches({
    collections: [collectionSlug],
    resync: hearOffPage,
    run: async (changes, signal) => {
      await refreshSettled();

      if (signal.aborted) return;

      const news = changes.filter(
        ({ id, operation, updatedAt }) => operation === 'delete' || !isShown(id, updatedAt),
      );

      if (news.some(mustRender)) render();
      else if (news.length) hearOffPage();
    },
    delay: (change) => {
      const gather = change && pendingSaves.pending() ? LIVE_BATCH_DELAY : 0;

      if (where === false || !data?.docs.length || (change && mustRender(change))) return gather;

      return Math.max(gather, lastAsked.current + LIVE_REFRESH_INTERVAL - Date.now());
    },
  });

  return heard;
}
