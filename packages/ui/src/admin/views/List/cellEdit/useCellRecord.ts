'use client';

import { usePreferences, useServerFunctions } from '@payloadcms/ui';
import type { Data, FormState, SanitizedCollectionPermission } from 'payload';
import { useEffect, useState } from 'react';

import { primeDocPreferences } from '../../../utilities/primeDocPreferences.js';

type CellRecord = { data: Data; state: FormState };

/**
 * A cell editor's record and form: the row's own values when `instant` holds them, otherwise the
 * record fetched and turned into form state. Either way the record's document preferences go into
 * Payload's cache first, because Payload's own preference fetch never settles offline and would
 * hold the form's request queue.
 */
export function useCellRecord({
  action,
  apiRoute,
  collectionSlug,
  id,
  instant,
  onDone,
  permissions,
}: {
  action: string;
  apiRoute: string;
  collectionSlug: string;
  id: string;
  instant?: CellRecord;
  onDone: (done: 'cancel') => void;
  permissions?: SanitizedCollectionPermission;
}): CellRecord | undefined {
  const { getFormState } = useServerFunctions();
  const { syncPreference } = usePreferences();
  const [loaded, setLoaded] = useState<CellRecord | undefined>(instant);

  useEffect(() => {
    const controller = new AbortController();

    if (instant) {
      void primeDocPreferences({
        apiRoute,
        collectionSlug,
        id,
        signal: controller.signal,
        syncPreference,
      }).catch(() => undefined);

      return () => controller.abort();
    }

    void (async () => {
      try {
        const [response, docPreferences] = await Promise.all([
          fetch(action, { credentials: 'include', signal: controller.signal }),
          primeDocPreferences({
            apiRoute,
            collectionSlug,
            id,
            signal: controller.signal,
            syncPreference,
          }),
        ]);

        if (!response.ok) throw new Error(response.statusText);

        const data = (await response.json()) as Data;

        const { state } = await getFormState({
          collectionSlug,
          data,
          docPermissions: permissions,
          docPreferences,
          id,
          operation: 'update',
          renderAllFields: true,
          schemaPath: collectionSlug,
          signal: controller.signal,
          skipValidation: true,
        });

        if (!controller.signal.aborted && state) setLoaded({ data, state });
      } catch {
        if (!controller.signal.aborted) onDone('cancel');
      }
    })();

    return () => controller.abort();
  }, [
    action,
    apiRoute,
    collectionSlug,
    getFormState,
    id,
    instant,
    onDone,
    permissions,
    syncPreference,
  ]);

  return loaded;
}
