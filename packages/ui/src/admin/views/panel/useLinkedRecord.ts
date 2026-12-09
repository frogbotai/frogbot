'use client';

import { useRouter } from '@payloadcms/ui';
import { type RefObject, useEffect, useRef } from 'react';

import { editURL, type readLinkedRecord } from './panelNavigation.js';
import type { RecordPanelState } from './types.js';

/**
 * Follows the record the panel is linked to: the embedded panel's `record`, or `?record=` as
 * reload, Back and shared links change it. A link to a record of another collection that has
 * `panel: false` closes the panel and opens the record's edit page instead, once per link.
 * `jump` shows a record, or closes the panel, with no back link.
 */
export function useLinkedRecord({
  adminRoute,
  collectionSlug,
  embedded,
  enabled,
  jump,
  linked,
  record,
  recordParam,
  stateRef,
}: {
  adminRoute: string;
  collectionSlug: string;
  embedded: boolean;
  enabled: boolean;
  jump: (next: RecordPanelState) => void;
  linked: ReturnType<typeof readLinkedRecord>;
  record: string | undefined;
  recordParam: string | undefined;
  stateRef: RefObject<RecordPanelState>;
}): void {
  const router = useRouter();
  const routerRef = useRef(router);
  const redirectedRef = useRef<string | undefined>(undefined);
  const linkedCollection = linked?.collection;
  const linkedId = linked?.id;
  const withoutPanel = linked?.withoutPanel ?? false;

  useEffect(() => {
    routerRef.current = router;
  });

  useEffect(() => {
    if (!embedded || !record) return;

    const current = stateRef.current;

    if (current.mode === 'edit' && current.id === record && current.collection === collectionSlug) {
      return;
    }

    jump({ collection: collectionSlug, id: record, mode: 'edit' });
  }, [collectionSlug, embedded, jump, record, stateRef]);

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

    if (current.mode === 'edit') jump({ mode: 'closed' });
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
