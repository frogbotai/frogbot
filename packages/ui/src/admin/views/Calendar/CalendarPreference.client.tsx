'use client';

import { useServerFunctions } from '@payloadcms/ui';
import { useCallback, useEffect } from 'react';

import { getViewPreferenceKey, patchPreference } from '../preferences.js';
import type { CalendarPreferenceValue } from './data.js';

/**
 * Saves the date and zoom a calendar or timeline was opened at from the URL, for its next visit.
 * It patches only those keys, so the timeline's folded bands and band width stay as they are.
 */
export function CalendarPreference({
  collectionSlug,
  date,
  mode,
  viewSlug,
}: {
  collectionSlug: string;
  date?: string;
  mode?: CalendarPreferenceValue['mode'];
  viewSlug: string;
}) {
  const { serverFunction } = useServerFunctions();

  useEffect(() => {
    if (date === undefined && mode === undefined) return;

    void patchPreference({
      key: getViewPreferenceKey(collectionSlug, viewSlug),
      patch: {
        ...(date === undefined ? {} : { date }),
        ...(mode === undefined ? {} : { mode }),
      },
      serverFunction,
    });
  }, [collectionSlug, date, mode, serverFunction, viewSlug]);

  return null;
}

/** Merges `value` into a calendar view's saved preference, such as the all-day row's expansion. */
export function useSaveCalendarPreference(collectionSlug: string, viewSlug: string) {
  const { serverFunction } = useServerFunctions();

  return useCallback(
    (value: Partial<CalendarPreferenceValue>) => {
      void patchPreference({
        key: getViewPreferenceKey(collectionSlug, viewSlug),
        patch: value,
        serverFunction,
      });
    },
    [collectionSlug, serverFunction, viewSlug],
  );
}
