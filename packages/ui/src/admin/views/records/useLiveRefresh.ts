'use client';

import { useRouter } from '@payloadcms/ui';
import { useCallback, useEffect, useRef, useTransition } from 'react';

import { whenChangesFree } from '../../../hooks/use-change-hold.js';

/** The least time between two server refreshes of the page. */
export const LIVE_REFRESH_INTERVAL = 1000;

type Refresh = () => void;

const page: {
  cancel?: () => void;
  held: boolean;
  holds: number;
  last: number;
  refresh?: Refresh;
  timer?: ReturnType<typeof setTimeout>;
  users: number;
} = { held: false, holds: 0, last: 0, users: 0 };

function fire(): void {
  let ran = false;
  const stop = whenChangesFree(() => {
    ran = true;
    page.cancel = undefined;

    if (page.holds) {
      page.held = true;

      return;
    }

    page.last = Date.now();
    page.refresh?.();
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

      queueMicrotask(() => {
        if (page.holds || !page.held || !page.users) return;

        page.held = false;
        fire();
      });
    };
  }, [active]);
}

/**
 * Renders the server view again right away for a person's own change, such as a saved cell or a new
 * row, and says while it is on its way. The page's live refreshes wait until it lands. It replaces
 * the address with itself, because `router.refresh()` clears the selected rows once the list has
 * rewritten its own address.
 */
export function useRefreshNow(): [refreshing: boolean, refresh: () => void] {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();

  useRefreshHold(refreshing);

  const refresh = useCallback(() => {
    const { pathname, search } = window.location;

    startTransition(() => router.replace(`${pathname}${search}`, { scroll: false }));
  }, [router]);

  return [refreshing, refresh];
}

/**
 * Asks the server-rendered view to render again, after a save in the record panel or a change made
 * elsewhere. Every caller on the page shares one schedule: at most one refresh a second, and never
 * while a cell editor or inline add holds text, the record panel's create form is open
 * (`useRefreshHold`), or a person's own refresh is on its way (`useRefreshNow`). Two refreshes in
 * flight at once make Next.js give up on the soft refresh and reload the whole page, which loses
 * open drafts and focus. So does a `?record=` write while a refresh is in flight, which a create
 * form's save makes when the panel switches to the new record.
 */
export function useLiveRefresh(): Refresh {
  const router = useRouter();
  const routerRef = useRef(router);

  routerRef.current = router;

  useEffect(() => {
    page.users += 1;
    page.refresh = () => routerRef.current.refresh();

    return () => {
      page.users -= 1;
      if (page.users) return;

      clearTimeout(page.timer);
      page.cancel?.();
      page.timer = undefined;
      page.cancel = undefined;
      page.held = false;
      page.last = 0;
      page.refresh = undefined;
    };
  }, []);

  return schedule;
}
