'use client';

import { useConfig } from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import { useEffect, useRef } from 'react';

import { getPath } from '../cells.js';
import { useRecordPanel } from '../panel/RecordPanelProvider.client.js';

/**
 * Moves a dated view to the record a shared link opened (`?record=<id>`) when the range on screen
 * doesn't hold it: once, on first open, to the record's date in the first of `dates` it has.
 */
export function useRevealRecord({
  collectionSlug,
  dates,
  loaded,
  navigate,
  rows,
}: {
  collectionSlug: string;
  /** The date fields to try, in order, such as the start and then the end. */
  dates: Array<string | undefined>;
  loaded: boolean;
  navigate: (date: string) => void;
  rows: Array<{ id: number | string }>;
}): void {
  const { config } = useConfig();
  const { openId } = useRecordPanel();
  const linked = useRef(openId);
  const latest = useRef({ dates, navigate });

  useEffect(() => {
    latest.current = { dates, navigate };
  });

  const missing = loaded && linked.current !== undefined;
  const shown = rows.some((row) => String(row.id) === linked.current);

  useEffect(() => {
    const id = linked.current;
    if (!missing || !id) return;

    linked.current = undefined;
    if (shown) return;

    void fetch(
      formatAdminURL({
        apiRoute: config.routes.api,
        path: `/${collectionSlug}/${encodeURIComponent(id)}?depth=0`,
      }),
      { credentials: 'include' },
    )
      .then((response) => (response.ok ? response.json() : undefined))
      .then((doc: Record<string, unknown> | undefined) => {
        const date = latest.current.dates
          .map((path) => (path && doc ? getPath(doc, path) : undefined))
          .find((value): value is string => typeof value === 'string' && value !== '');

        if (date) latest.current.navigate(date);
      })
      .catch(() => undefined);
  }, [collectionSlug, config.routes.api, missing, shown]);
}
