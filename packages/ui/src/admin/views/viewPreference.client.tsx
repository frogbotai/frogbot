'use client';

import { useServerFunctions } from '@payloadcms/ui';
import { useCallback, useEffect } from 'react';

import { getViewPreferenceKey, patchPreference, type PreferencePatch } from './preferences.js';

/** Merges a patch into what a view remembers for the person, leaving its other keys as they are. */
export function usePatchViewPreference(collectionSlug: string, viewSlug: string) {
  const { serverFunction } = useServerFunctions();

  return useCallback(
    (patch: PreferencePatch) => {
      void patchPreference({
        key: getViewPreferenceKey(collectionSlug, viewSlug),
        patch,
        serverFunction,
      });
    },
    [collectionSlug, serverFunction, viewSlug],
  );
}

/** Saves the date and mode a calendar or timeline was opened at from the URL, for its next visit. */
export function RememberRange({
  collectionSlug,
  date,
  mode,
  viewSlug,
}: {
  collectionSlug: string;
  date?: string;
  mode?: string;
  viewSlug: string;
}) {
  const remember = usePatchViewPreference(collectionSlug, viewSlug);

  useEffect(() => {
    if (date === undefined && mode === undefined) return;

    remember({
      ...(date === undefined ? {} : { date }),
      ...(mode === undefined ? {} : { mode }),
    });
  }, [date, mode, remember]);

  return null;
}
