'use client';

import { type RefObject, useEffect } from 'react';

import { isInOpenMenu } from '../../../components/side-panel-bar.js';
import { isTyping } from './panelKeys.js';
import { adjacentRecord, revealRecord, revealUnloaded, viewRecordIds } from './recordSteps.js';
import type { RecordPanelContextValue } from './types.js';

/**
 * While the panel is open, `j` and `k` open the view's next and previous record and scroll it
 * into sight, or scroll to the ones still to load so the next press opens them, unless the key goes to a field, a menu or a layer `isLayerOpen` reports.
 */
export function useRecordStepKeys({
  asideRef,
  isLayerOpenRef,
  open,
  openRecord,
  viewRef,
}: {
  asideRef: RefObject<HTMLElement | null>;
  isLayerOpenRef: RefObject<(event: KeyboardEvent) => boolean>;
  open: boolean;
  openRecord: RefObject<Pick<RecordPanelContextValue, 'open' | 'openId'>>;
  viewRef: RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const step = event.key === 'j' ? 1 : event.key === 'k' ? -1 : 0;
      if (!step || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target) || isInOpenMenu(event.target) || isLayerOpenRef.current(event)) {
        return;
      }

      const { openId } = openRecord.current;
      const view = viewRef.current;
      if (!openId || !view) return;
      const next = adjacentRecord(viewRecordIds(view, asideRef.current), openId, step);
      if (next === undefined) return;

      event.preventDefault();

      if (!next) {
        revealUnloaded({ current: openId, skip: asideRef.current, step, view });

        return;
      }

      openRecord.current.open(next);
      requestAnimationFrame(() => revealRecord(view, next, asideRef.current));
    };

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [asideRef, isLayerOpenRef, open, openRecord, viewRef]);
}
