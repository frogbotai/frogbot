'use client';

import { usePreferences } from '@payloadcms/ui';
import { useEffect, useState } from 'react';

import { clampPanelWidth, getPanelPreferenceKey } from './config.js';

/** The panel's width, saved per user and collection; `reset` goes back to `initial` and saves it. */
export function usePanelWidth(collectionSlug: string, initial: number) {
  const { getPreference, setPreference } = usePreferences();
  const key = getPanelPreferenceKey(collectionSlug);
  const [width, setWidth] = useState(initial);

  useEffect(() => {
    let active = true;

    void getPreference<{ width?: number } | undefined>(key).then((value) => {
      if (active && typeof value?.width === 'number') setWidth(clampPanelWidth(value.width));
    });

    return () => {
      active = false;
    };
  }, [getPreference, key]);

  const save = (next: number) => void setPreference(key, { width: next });

  const reset = () => {
    setWidth(initial);
    save(initial);
  };

  return { reset, save, setWidth, width };
}
