'use client';

import { useRouter } from '@payloadcms/ui';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';

import { whenChangesFree } from '../../../hooks/use-change-hold.js';

/** The least time between two server refreshes of the page. */
export const LIVE_REFRESH_INTERVAL = 1000;

type Refresh = () => void;

type Host = (run: Run) => void;

type Run = { done: (() => void)[]; host?: Host; navigate?: () => void };

const page: {
  after: Set<() => void>;
  cancel?: () => void;
  held: boolean;
  holds: number;
  hosts: Set<Host>;
  last: number;
  running?: Run;
  timer?: ReturnType<typeof setTimeout>;
  waiting: Run[];
} = { after: new Set(), held: false, holds: 0, hosts: new Set(), last: 0, waiting: [] };

function clearLive(): void {
  clearTimeout(page.timer);
  page.cancel?.();
  page.timer = undefined;
  page.cancel = undefined;
  page.held = false;
}

function start(run: Run): void {
  const [host] = page.hosts;

  clearLive();
  page.last = Date.now();
  page.running = run;
  run.host = host;
  host(run);
}

function land(run: Run): void {
  if (page.running !== run) return;

  const after = [...page.after];

  page.running = undefined;
  page.after.clear();
  after.forEach((change) => change());
  run.done.forEach((resolve) => resolve());

  if (!page.hosts.size) return;

  const next = page.waiting.shift();

  if (next) start(next);
  else release();
}

function leave(host: Host): void {
  page.hosts.delete(host);
  if (page.running?.host === host) land(page.running);
  if (page.hosts.size) return;

  page.waiting.splice(0).forEach(({ done }) => done.forEach((resolve) => resolve()));
  page.last = 0;
  clearLive();
}

function release(): void {
  if (!page.held || page.holds || page.running || !page.hosts.size) return;

  page.held = false;
  fire();
}

function fire(): void {
  let ran = false;
  const stop = whenChangesFree(() => {
    ran = true;
    page.cancel = undefined;

    if (page.holds || page.running) page.held = true;
    else start({ done: [] });
  });

  if (!ran) page.cancel = stop;
}

function schedule(): void {
  if (page.timer !== undefined || page.cancel || page.held) return;

  page.timer = setTimeout(
    () => {
      page.timer = undefined;
      fire();
    },
    Math.max(0, page.last + LIVE_REFRESH_INTERVAL - Date.now()),
  );
}

function refreshPage(refresh: Refresh, navigate?: () => void): Promise<void> {
  if (!page.hosts.size) {
    (navigate ?? refresh)();

    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const joined = navigate ? undefined : page.waiting.at(-1);

    if (joined) {
      joined.done.push(resolve);

      return;
    }

    const run: Run = { done: [resolve], navigate };

    if (page.running) page.waiting.push(run);
    else start(run);
  });
}

function useHost(): Refresh {
  const router = useRouter();
  const routerRef = useRef(router);
  const [shown, setShown] = useState<Run>();
  const refresh = useCallback(() => routerRef.current.refresh(), []);

  routerRef.current = router;

  useEffect(() => {
    if (shown) land(shown);
  }, [shown]);

  useEffect(() => {
    const host: Host = (run) =>
      startTransition(() => {
        setShown(run);
        (run.navigate ?? refresh)();
      });

    page.hosts.add(host);

    return () => leave(host);
  }, [refresh]);

  return refresh;
}

/**
 * Holds the page's live refreshes while `active`, and runs a held one once the last hold ends,
 * unless the view went away with it. Unlike `useChangeHold`, pushed row changes still apply.
 */
export function useRefreshHold(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;

    page.holds += 1;

    return () => {
      page.holds -= 1;
      queueMicrotask(release);
    };
  }, [active]);
}

/**
 * Runs a shallow change of the URL at once, or as soon as the running refresh has landed and before
 * the next one starts. Next.js can't match a refresh to a URL that changed under it, and reloads
 * the whole page at the old one. Returns the cancel of a change that hasn't run.
 */
export function afterRefresh(change: () => void): () => void {
  if (page.running) page.after.add(change);
  else change();

  return () => page.after.delete(change);
}

/**
 * Asks the server-rendered view to render again, after a save in the record panel or a change made
 * elsewhere. Every caller on the page shares one schedule: at most one refresh a second, one at a
 * time, and never while a cell editor or inline add holds text, or the record panel's create form
 * is open. Two refreshes in flight at once make Next.js give up on the soft refresh and reload the
 * whole page, which loses open drafts and focus. So does a change of the URL while a refresh is in
 * flight, which waits for it in `afterRefresh`.
 */
export function useLiveRefresh(): Refresh {
  useHost();

  return schedule;
}

/**
 * Renders the server-rendered view again without the live schedule's wait, for the person's own
 * save, retry or reset. It shares the page's one refresh at a time: it starts at once, or as soon
 * as the running refresh has landed. `navigate` replaces the plain refresh, for a change of URL.
 * The promise resolves once a refresh that started after the call is on screen.
 */
export function usePageRefresh(): (navigate?: () => void) => Promise<void> {
  const refresh = useHost();

  return useCallback((navigate) => refreshPage(refresh, navigate), [refresh]);
}
