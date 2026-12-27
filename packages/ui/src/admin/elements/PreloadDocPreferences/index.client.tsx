'use client';

import { useConfig, useDocumentInfo, usePreferences } from '@payloadcms/ui';
import { useEffect } from 'react';

import { primeDocPreferences } from '../../utilities/primeDocPreferences.js';

/**
 * Loads an open record's document preferences before its form asks for them. Payload's form reads
 * them on the first edit, and a read that fails offline never settles, which would lock every later
 * save. When loading them fails, the form goes on without any. FrogBot adds it to every collection's
 * `beforeDocumentControls`, so it runs on the record page, in the record panel and in drawers.
 */
export function PreloadDocPreferences() {
  const { config } = useConfig();
  const { collectionSlug, id } = useDocumentInfo();
  const { syncPreference } = usePreferences();
  const apiRoute = config.routes.api;

  useEffect(() => {
    if (!collectionSlug || id === undefined || id === null || id === '') return undefined;

    const controller = new AbortController();

    primeDocPreferences({
      apiRoute,
      collectionSlug,
      id: String(id),
      signal: controller.signal,
      syncPreference,
    }).catch(() => {
      if (!controller.signal.aborted) syncPreference(`collection-${collectionSlug}-${id}`, null);
    });

    return () => controller.abort();
  }, [apiRoute, collectionSlug, id, syncPreference]);

  return null;
}
