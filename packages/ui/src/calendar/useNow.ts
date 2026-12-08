'use client';

import { useEffect, useState } from 'react';

/**
 * The current time in ms, refreshed every minute and whenever the window regains focus or the tab
 * becomes visible, so "today" turns over at midnight and after a laptop wakes. `null` on the
 * server and in the first client render, so markup hydrates without a mismatch.
 */
export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    let timer: number | undefined;

    const schedule = () => {
      window.clearTimeout(timer);

      timer = window.setTimeout(
        () => {
          tick();
          schedule();
        },
        60_000 - (Date.now() % 60_000),
      );
    };

    const refresh = () => {
      tick();
      schedule();
    };

    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return now;
}
