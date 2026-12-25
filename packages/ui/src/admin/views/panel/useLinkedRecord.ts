'use client';

import { useRouter } from '@payloadcms/ui';
import { type RefObject, useEffect, useRef } from 'react';

import { editURL, type readLinkedRecord } from './panelNavigation.js';
import type { RecordPanelForm, RecordPanelState } from './types.js';
import type { WriteRecordParam } from './useRecordParam.js';
import { useSheetBack } from './useSheetBack.js';

/**
 * Follows the record the panel is linked to: the embedded panel's `record`, or `?record=` as
 * reload, Back and shared links change it. A link to a record of another collection that has
 * `panel: false` closes the panel and opens the record's edit page instead, once per link.
 * `jump` shows a record, or closes the panel, with no back link. When `?record=` goes away,
 * the panel closes the way ✕ does: saving or asking first (`useSheetBack`).
 */
export function useLinkedRecord({
  adminRoute,
  askToLeave,
  close,
  collectionSlug,
  embedded,
  enabled,
  formRef,
  jump,
  linked,
  livePreview,
  record,
  recordParam,
  stateRef,
  writeRecordParam,
}: {
  adminRoute: string;
  askToLeave: (action: () => void, id: string | undefined, collection: string) => void;
  close: () => void;
  collectionSlug: string;
  embedded: boolean;
  enabled: boolean;
  formRef: RefObject<RecordPanelForm | undefined>;
  jump: (next: RecordPanelState) => void;
  linked: ReturnType<typeof readLinkedRecord>;
  /** The embedded panel's next record starts in Live Preview, as the first one does. */
  livePreview: boolean;
  record: string | undefined;
  recordParam: string | undefined;
  stateRef: RefObject<RecordPanelState>;
  writeRecordParam: WriteRecordParam;
}): void {
  const router = useRouter();
  const closeFromBack = useSheetBack({
    askToLeave,
    close,
    collectionSlug,
    embedded,
    formRef,
    jump,
    stateRef,
    writeRecordParam,
  });

  const routerRef = useRef(router);
  const closeRef = useRef(closeFromBack);
  const redirectedRef = useRef<string | undefined>(undefined);
  const linkedCollection = linked?.collection;
  const linkedId = linked?.id;
  const withoutPanel = linked?.withoutPanel ?? false;

  useEffect(() => {
    routerRef.current = router;
    closeRef.current = closeFromBack;
  });

  useEffect(() => {
    if (!embedded || !record) return;

    const current = stateRef.current;

    if (current.mode === 'edit' && current.id === record && current.collection === collectionSlug) {
      return;
    }

    jump({
      collection: collectionSlug,
      id: record,
      mode: 'edit',
      ...(livePreview ? { preview: true } : {}),
    });
  }, [collectionSlug, embedded, jump, livePreview, record, stateRef]);

  useEffect(() => {
    if (!enabled || embedded) return;

    const live = new URL(window.location.href).searchParams.get('record') ?? undefined;

    if (live !== recordParam) return;

    const current = stateRef.current;

    if (linkedId !== undefined && linkedCollection !== undefined && withoutPanel) {
      if (redirectedRef.current === recordParam) return;
      redirectedRef.current = recordParam;
      if (current.mode !== 'closed') jump({ mode: 'closed' });
      routerRef.current.push(editURL(adminRoute, linkedCollection, linkedId));

      return;
    }

    redirectedRef.current = undefined;

    if (linkedId !== undefined && linkedCollection !== undefined) {
      if (
        current.mode === 'edit' &&
        current.id === linkedId &&
        current.collection === linkedCollection
      ) {
        return;
      }

      jump({ collection: linkedCollection, id: linkedId, mode: 'edit' });

      return;
    }

    if (current.mode === 'edit') closeRef.current();
  }, [
    adminRoute,
    embedded,
    enabled,
    jump,
    linkedCollection,
    linkedId,
    recordParam,
    stateRef,
    withoutPanel,
  ]);
}
