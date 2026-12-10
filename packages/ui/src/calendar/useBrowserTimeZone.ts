'use client';

import { useSyncExternalStore } from 'react';

const subscribe = (changed: () => void) => {
  window.addEventListener('focus', changed);

  return () => window.removeEventListener('focus', changed);
};

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => null;

/**
 * The browser's time zone, or `null` on the server and during hydration. It is read again whenever
 * the window gets focus, so a zone changed while away shows (118).
 */
export function useBrowserTimeZone(): string | null {
  return useSyncExternalStore(subscribe, browserZone, serverZone);
}
