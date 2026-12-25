'use client';

import { useCallback, useSyncExternalStore } from 'react';

const MOBILE_QUERY = '(max-width: 767px)';

/** Whether a CSS media query matches, kept in sync as the window changes. `false` on the server. */
export function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (callback: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', callback);

      return () => media.removeEventListener('change', callback);
    },
    [query],
  );

  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function useIsMobile() {
  return useMediaQuery(MOBILE_QUERY);
}

/** Whether the window is phone-sized right now, for event handlers. */
export function isMobile(): boolean {
  return window.matchMedia(MOBILE_QUERY).matches;
}
