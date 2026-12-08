'use client';

import { usePreferences } from '@payloadcms/ui';
import { useCallback, useEffect } from 'react';

import { getViewPreferenceUpdate } from '../preferences.js';
import { useViewWidth } from '../viewWidth.js';
import type { CalendarPreferenceValue } from './data.js';

/**
 * Saves the date and zoom a calendar or timeline was opened at from the URL, for its next visit.
 * Day on a phone-wide view isn't saved, since a phone opens on Day anyway, so it never changes
 * the mode a desktop opens in.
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
  const { getPreference, setPreference } = usePreferences();
  const viewWidth = useViewWidth();
  const savedMode = viewWidth === 'phone' && mode === 'day' ? undefined : mode;

  useEffect(() => {
    if (viewWidth === undefined || (date === undefined && savedMode === undefined)) return;
    const [key, value] = getViewPreferenceUpdate<CalendarPreferenceValue>(
      collectionSlug,
      viewSlug,
      {
        ...(date === undefined ? {} : { date }),
        ...(savedMode === undefined ? {} : { mode: savedMode }),
      },
    );

    void getPreference<CalendarPreferenceValue>(key).then((current) =>
      setPreference(key, { ...(current ?? {}), ...value }),
    );
  }, [collectionSlug, date, getPreference, savedMode, setPreference, viewSlug, viewWidth]);

  return null;
}

/** Merges `value` into a calendar view's saved preference, such as the all-day row's expansion. */
export function useSaveCalendarPreference(collectionSlug: string, viewSlug: string) {
  const { getPreference, setPreference } = usePreferences();

  return useCallback(
    (value: Partial<CalendarPreferenceValue>) => {
      const [key, update] = getViewPreferenceUpdate<CalendarPreferenceValue>(
        collectionSlug,
        viewSlug,
        value,
      );

      void getPreference<CalendarPreferenceValue>(key).then((current) =>
        setPreference(key, { ...(current ?? {}), ...update }),
      );
    },
    [collectionSlug, getPreference, setPreference, viewSlug],
  );
}
