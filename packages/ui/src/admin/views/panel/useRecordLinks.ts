'use client';

import { useConfig } from '@payloadcms/ui';
import { type RefObject, useEffect, useRef } from 'react';

import { useCellEditSlot, useRecordPanel } from './RecordPanelProvider.client.js';
import { rowRecordId } from './recordSteps.js';

const INTERACTIVE =
  'a, button, input, select, textarea, label, [role="button"], [role="checkbox"], [contenteditable="true"], .popup, [data-cell-edit]:not([data-cell-edit-click="false"])';

/**
 * Opens records in the panel from the view's own markup: a plain click on a link to a record's
 * edit page, or on a list row away from its controls. With the panel off, links keep their own
 * navigation and a row click opens the full edit page; while a cell edit is pending, a record link
 * opens that page through `guard` too, so the cell saves first. Cmd, Ctrl, Shift and middle clicks keep
 * the link's own behavior, so they open the full page in a new tab; a list's title cell, which
 * has no link when it isn't the first column, opens that tab itself. A double click selects the
 * record's title.
 */
export function useRecordLinks({
  collectionSlug,
  disabled = false,
  viewRef,
}: {
  collectionSlug: string;
  /** Opens nothing, as in the trash view, whose records the panel can't load. */
  disabled?: boolean;
  viewRef: RefObject<HTMLElement | null>;
}): void {
  const { config, getEntityConfig } = useConfig();
  const panel = useRecordPanel();
  const panelRef = useRef(panel);
  const { cellEditPending } = useCellEditSlot();
  const adminRoute = config.routes.admin;
  const views = (
    getEntityConfig({ collectionSlug }).admin?.custom?.frogbot as
      { views?: Array<{ slug: string }> } | undefined
  )?.views;

  const reserved = new Set(['create', 'trash', ...(views ?? []).map(({ slug }) => slug)]);
  const reservedKey = [...reserved].join('\n');

  useEffect(() => {
    panelRef.current = panel;
  });

  useEffect(() => {
    if (disabled) return;
    const prefix = `${adminRoute.replace(/\/$/, '')}/collections/${collectionSlug}/`;
    const skip = new Set(reservedKey.split('\n'));

    const recordFromLink = (anchor: HTMLAnchorElement): string | undefined => {
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || !url.pathname.startsWith(prefix)) return;
      let rest: string;

      try {
        rest = decodeURIComponent(url.pathname.slice(prefix.length));
      } catch {
        return;
      }

      return rest && !rest.includes('/') && !skip.has(rest) ? rest : undefined;
    };

    const onClick = (event: MouseEvent) => {
      const view = viewRef.current;
      const target = event.target as Element | null;
      if (!view || !target || !view.contains(target) || event.button !== 0) return;

      const anchor = target.closest<HTMLAnchorElement>('a[href]');

      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        const title = anchor || event.altKey ? null : target.closest('[data-title-cell]');
        const id = title?.parentElement ? rowRecordId(title.parentElement) : undefined;
        if (!id) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        panelRef.current.open(id, event);

        return;
      }

      if (anchor) {
        if (!panelRef.current.enabled && !cellEditPending()) return;
        const id = anchor.target && anchor.target !== '_self' ? undefined : recordFromLink(anchor);
        if (!id) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        panelRef.current.open(id, { detail: event.detail });

        return;
      }

      const row = target.closest<HTMLElement>('.table tbody > tr');
      if (!row || target.closest(INTERACTIVE)) return;
      const id = rowRecordId(row);
      if (id) panelRef.current.open(id, { detail: event.detail });
    };

    document.addEventListener('click', onClick, true);

    return () => document.removeEventListener('click', onClick, true);
  }, [adminRoute, cellEditPending, collectionSlug, disabled, reservedKey, viewRef]);
}
