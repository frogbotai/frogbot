'use client';

import { usePreferences } from '@payloadcms/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { clampPanelWidth, getPanelPreferenceKey } from './config.js';
import { claimMatches, type TitleFocus } from './titleFocus.js';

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

/** Requests for the panel's title to take focus, claimed by the record that matches them. */
export function useTitleFocusRequests(recordKey: string, mode: string, collection: string) {
  const ref = useRef<{ key: string; select: boolean; text: string }>(undefined);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (mode === 'create') ref.current = { key: recordKey, select: false, text: '' };
  }, [mode, recordKey]);

  const request = useCallback((key: string, select: boolean) => {
    ref.current = { key, select, text: '' };
    setTick((last) => last + 1);
  }, []);

  const value = useMemo<TitleFocus>(
    () => ({
      claim: (id) => {
        const pending = ref.current;
        if (!pending || !claimMatches(pending.key, id, collection)) return;
        ref.current = undefined;

        return { select: pending.select, text: pending.text };
      },
      tick,
    }),
    [collection, tick],
  );

  return { pending: ref, request, value };
}
