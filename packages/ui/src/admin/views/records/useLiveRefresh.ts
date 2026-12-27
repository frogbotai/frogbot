'use client';

import { useRouter, useSearchParams } from '@payloadcms/ui';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';

import { whenChangesFree } from '../../../hooks/use-change-hold.js';

/** The least time between two server refreshes of the page. */
export const LIVE_REFRESH_INTERVAL = 1000;

type Refresh = () => void;

type Change = () => Promise<void> | undefined;

type Host = { refresh: Refresh; show: (run: Run) => void };

type Run = { done: (() => void)[]; hosts?: Set<Host>; landed?: boolean; navigate?: () => void };

const page: {
  after: Set<Change>;
  cancel?: () => void;
  held: boolean;
  holds: number;
  hosts: Set<Host>;
  last: number;
  running?: Run;
  settles: Set<Change>;
  timer?: ReturnType<typeof setTimeout>;
  waiting: Run[];
} = {
  after: new Set(),
  held: false,
  holds: 0,
  hosts: new Set(),
  last: 0,
  settles: new Set(),
  waiting: [],
};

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
  run.hosts = new Set(page.hosts);

  startTransition(() => {
    page.hosts.forEach(({ show }) => show(run));
    (run.navigate ?? host.refresh)();
  });
}

function land(run: Run): void {
  if (page.running !== run || run.landed) return;

  const after = [...page.after];

  run.landed = true;
  page.after.clear();

  const moves = after.map((change) => change()).filter((move) => move !== undefined);
  const settling = [...page.settles].map((settle) => settle()).filter((wait) => wait !== undefined);

  if (settling.length) void Promise.all(settling).then(() => finish(run));
  else finish(run);

  if (moves.length) void Promise.all(moves).then(() => proceed(run));
  else proceed(run);
}

function finish({ done }: Run): void {
  done.forEach((resolve) => resolve());
}

function proceed(run: Run): void {
  if (page.running !== run) return;

  const after = [...page.after];

  page.running = undefined;
  page.after.clear();
  after.forEach(afterRefresh);

  if (page.running || !page.hosts.size) return;

  const next = page.waiting.shift();

  if (next) start(next);
  else release();
}

function leave(host: Host): void {
  const { hosts, running } = page;

  hosts.delete(host);
  running?.hosts?.delete(host);
  if (running && !running.hosts?.size) land(running);
  if (hosts.size) return;

  page.running = undefined;
  page.waiting.splice(0).forEach(finish);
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
  if (!page.hosts.size) return;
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
  const known = useSearchParams().toString();
  const latest = useRef({ known, router });
  const [shown, setShown] = useState<Run>();

  const refresh = useCallback(() => {
    const { known, router } = latest.current;
    const { search } = window.location;

    if (new URLSearchParams(search).toString() === known) router.refresh();
    else void router.replace(search || '?', { scroll: false });
  }, []);

  latest.current = { known, router };

  useEffect(() => {
    if (shown) queueMicrotask(() => land(shown));
  }, [shown]);

  useEffect(() => {
    const host: Host = { refresh, show: setShown };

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
 * the whole page at the old one. A change that goes back in the history returns a promise of the
 * move, which the next refresh waits for. Returns the cancel of a change that hasn't run.
 */
export function afterRefresh(change: Change): () => void {
  if (page.running) {
    page.after.add(change);

    return () => page.after.delete(change);
  }

  const move = change();

  if (move) {
    const run: Run = { done: [], landed: true };

    page.running = run;
    void move.then(() => proceed(run));
  }

  return () => undefined;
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
 * The promise resolves once a refresh that started after the call is on screen, with the rows a view
 * loads after it (`useRefreshSettle`).
 *
 * Payload adds a list's saved page size, sort and columns to the URL before Next.js listens for it.
 * A plain refresh would put the older URL back, and Payload would add them again as a new query,
 * which clears the ticked rows. Such a page navigates to its own URL instead.
 */
export function usePageRefresh(): (navigate?: () => void) => Promise<void> {
  const refresh = useHost();

  return useCallback((navigate) => refreshPage(refresh, navigate), [refresh]);
}

/**
 * Keeps the `usePageRefresh` promises of a refresh that landed waiting while the view is `loading`
 * the rows that refresh left out, so a saved draft stays until its row shows.
 */
export function useRefreshSettle(loading: boolean): void {
  const latest = useRef(loading);
  const waiting = useRef<(() => void)[]>([]);

  latest.current = loading;

  const settle = useCallback(() => waiting.current.splice(0).forEach((resolve) => resolve()), []);

  useEffect(() => {
    const wait = () =>
      latest.current
        ? new Promise<void>((resolve) => void waiting.current.push(resolve))
        : undefined;

    page.settles.add(wait);

    return () => {
      page.settles.delete(wait);
      settle();
    };
  }, [settle]);

  useEffect(() => {
    if (!loading) settle();
  }, [loading, settle]);
}

/** `usePageRefresh` for a view that shows the wait: `refreshing` until the refresh is on screen. */
export function useRefreshNow(): [refreshing: boolean, refresh: () => void] {
  const refreshPage = usePageRefresh();
  const [running, setRunning] = useState(0);

  const refresh = useCallback(() => {
    setRunning((count) => count + 1);
    void refreshPage().then(() => setRunning((count) => count - 1));
  }, [refreshPage]);

  return [running > 0, refresh];
}
