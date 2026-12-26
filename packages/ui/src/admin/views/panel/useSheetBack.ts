'use client';

import { type RefObject, useCallback, useEffect, useRef } from 'react';

import { isMobile } from '../../../hooks/use-mobile.js';
import { shallowPopEvent } from '../../utilities/shallowRoute.js';
import { formatRecordParam, onSheetEntry } from './panelNavigation.js';
import type { RecordPanelForm, RecordPanelState } from './types.js';
import type { WriteRecordParam } from './useRecordParam.js';

/**
 * Back on a phone pops the entry the sheet pushed, so the sheet closes the way ✕ does: unsaved
 * edits are saved first on autosave collections, and otherwise the entry comes back while the
 * person is asked to leave. Back is seen from `popstate`, since Next doesn't always hand a popped
 * shallow entry to `useSearchParams`, and from `shallowPopEvent` when the host's shallow route
 * listener took the `popstate`: a Create sheet has no `?record=` whose change would close it. Returns the close that `?record=` disappearing calls.
 */
export function useSheetBack({
  askToLeave,
  close,
  collectionSlug,
  embedded,
  formRef,
  show,
  stateRef,
  writeRecordParam,
}: {
  askToLeave: (action: () => void, id: string | undefined, collection: string) => void;
  close: () => void;
  collectionSlug: string;
  embedded: boolean;
  formRef: RefObject<RecordPanelForm | undefined>;
  show: (next: RecordPanelState) => void;
  stateRef: RefObject<RecordPanelState>;
  writeRecordParam: WriteRecordParam;
}): () => void {
  const closingRef = useRef(false);

  const closeFromBack = useCallback(() => {
    const current = stateRef.current;
    const form = formRef.current;

    if (current.mode === 'closed' || closingRef.current) return;

    if (!form?.modified) {
      show({ mode: 'closed' });

      return;
    }

    const id = current.mode === 'edit' ? current.id : undefined;
    const { collection } = current;

    const stay = () => {
      writeRecordParam(
        id === undefined ? undefined : formatRecordParam(collectionSlug, collection, id),
        { push: isMobile() },
      );

      askToLeave(close, id, collection);
    };

    if (!form.autosave || !form.flush) {
      stay();

      return;
    }

    closingRef.current = true;

    void form
      .flush()
      .then((saved) => (saved ? show({ mode: 'closed' }) : stay()), stay)
      .finally(() => {
        closingRef.current = false;
      });
  }, [askToLeave, close, collectionSlug, formRef, show, stateRef, writeRecordParam]);

  useEffect(() => {
    if (embedded) return;

    const onPop = () => {
      const record = new URL(window.location.href).searchParams.get('record');

      if (isMobile() && !onSheetEntry() && record === null) closeFromBack();
    };

    window.addEventListener('popstate', onPop);
    window.addEventListener(shallowPopEvent, onPop);

    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener(shallowPopEvent, onPop);
    };
  }, [closeFromBack, embedded, stateRef]);

  return closeFromBack;
}
