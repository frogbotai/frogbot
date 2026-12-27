'use client';

import { useConfig, useTranslation } from '@payloadcms/ui';
import { createContext, type ReactNode, use, useEffect, useSyncExternalStore } from 'react';

import { readDateSettings, type RecordDateContext } from '../formatRecordDate.js';
import { readTimeZoneCookie, TIME_ZONE_COOKIE, validTimeZone } from './zone.js';

type ViewerTime = { now?: number; timeZone?: string };

const ViewerTimeContext = createContext<ViewerTime>({});

const YEAR = 365 * 24 * 60 * 60;

const browserZone = () => validTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);

let clientNow = Date.now();
let clientZone = browserZone();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    clientNow = Date.now();
    clientZone = browserZone();

    timer = setInterval(() => {
      clientNow = Date.now();
      clientZone = browserZone();

      for (const notify of listeners) notify();
    }, 60_000);
  }

  listeners.add(listener);

  return () => {
    listeners.delete(listener);

    if (listeners.size === 0) clearInterval(timer);
  };
}

/**
 * The viewer's time zone: the zone the server rendered with during hydration, so the first paint
 * matches the server's HTML, then the browser's own.
 */
export function useViewerZone(): string | undefined {
  const { timeZone } = use(ViewerTimeContext);

  return useSyncExternalStore(
    subscribe,
    () => clientZone,
    () => timeZone,
  );
}

/** The current time, as the server saw it during hydration, then the browser's clock, each minute. */
export function useViewerNow(): number {
  const { now } = use(ViewerTimeContext);

  return useSyncExternalStore(
    subscribe,
    () => clientNow,
    () => now ?? clientNow,
  );
}

/** Everything `formatRecordDate` needs to write a date for this viewer. */
export function useRecordDateContext(): RecordDateContext {
  const { i18n } = useTranslation();
  const { config } = useConfig();

  return {
    dateFNS: i18n.dateFNS,
    dateFormat: readDateSettings(config.admin).dateFormat,
    locale: i18n.language,
    now: useViewerNow(),
    timeZone: useViewerZone(),
  };
}

/**
 * Hands the viewer's zone and the request time from the server to every date below, and saves
 * the browser's zone in the `frogbot-tz` cookie so the next server render already uses it. Dates
 * switch to the browser's zone after hydration, so a wrong first guess needs no refresh, which
 * would remount the page and drop what the viewer had started, such as a row selection.
 */
export function ViewerTimeClient({
  children,
  now,
  timeZone,
}: {
  children: ReactNode;
  now: number;
  timeZone: string;
}) {
  useEffect(() => {
    const zone = browserZone();

    if (!zone || readTimeZoneCookie(document.cookie) === zone) return;

    document.cookie = `${TIME_ZONE_COOKIE}=${zone}; Path=/; Max-Age=${YEAR}; SameSite=Lax`;
  }, []);

  return <ViewerTimeContext value={{ now, timeZone }}>{children}</ViewerTimeContext>;
}
