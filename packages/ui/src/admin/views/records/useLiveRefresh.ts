'use client';

import { useRouter } from '@payloadcms/ui';
import { useEffect, useRef } from 'react';

import { whenChangesFree } from '../../../hooks/use-change-hold.js';

/** The least time between two server refreshes of the page. */
export const LIVE_REFRESH_INTERVAL = 1000;

type Refresh = () => void;

const page: {
  cancel?: () => void;
  last: number;
  refresh?: Refresh;
  timer?: ReturnType<typeof setTimeout>;
  users: number;
} = { last: 0, users: 0 };

function schedule(): void {
  if (page.timer !== undefined || page.cancel) return;

  page.timer = setTimeout(
    () => {
      page.timer = undefined;

      let ran = false;
      const stop = whenChangesFree(() => {
        ran = true;
        page.cancel = undefined;
        page.last = Date.now();
        page.refresh?.();
      });

      if (!ran) page.cancel = stop;
    },
    Math.max(0, page.last + LIVE_REFRESH_INTERVAL - Date.now()),
  );
}

/**
 * Asks the server-rendered view to render again, after a save in the record panel or a change made
 * elsewhere. Every caller on the page shares one schedule: at most one refresh a second, and never
 * while a cell editor or inline add holds text, or the record panel's create form is open. Two
 * refreshes in flight at once make Next.js give up on the soft refresh and reload the whole page,
 * which loses open drafts and focus. So does a `?record=` write while a refresh is in flight, which
 * a create form's save makes when the panel switches to the new record.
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
      page.last = 0;
      page.refresh = undefined;
    };
  }, []);

  return schedule;
}
