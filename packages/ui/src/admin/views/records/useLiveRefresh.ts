'use client';

import { useRouter } from '@payloadcms/ui';
import { useEffect, useRef } from 'react';

import { whenChangesFree } from '../../../hooks/use-change-hold.js';

/** The least time between two server refreshes caused by changes made elsewhere. */
export const LIVE_REFRESH_INTERVAL = 1000;

/**
 * Asks the server-rendered view to render again after changes made elsewhere: at most once a
 * second, and never while a cell editor or inline add holds text; it waits for them instead.
 */
export function useLiveRefresh(): () => void {
  const router = useRouter();
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = useRef<(() => void) | undefined>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      cancel.current?.();
    },
    [],
  );

  return () => {
    if (timer.current !== undefined || cancel.current) return;

    timer.current = setTimeout(
      () => {
        timer.current = undefined;

        let ran = false;
        const stop = whenChangesFree(() => {
          ran = true;
          cancel.current = undefined;
          last.current = Date.now();
          router.refresh();
        });

        if (!ran) cancel.current = stop;
      },
      Math.max(0, last.current + LIVE_REFRESH_INTERVAL - Date.now()),
    );
  };
}
