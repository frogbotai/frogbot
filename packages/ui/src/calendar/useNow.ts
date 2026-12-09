'use client';

import { useEffect, useState } from 'react';

/**
 * The current time in ms, refreshed on each minute boundary and whenever the window regains focus
 * or the tab becomes visible, so "today" turns over at midnight. A 1 s watchdog catches a laptop
 * that slept and woke with the tab visible: a wall-clock jump of 5 s or more ticks at once. `null`
 * on the server and in the first client render, so markup hydrates without a mismatch.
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

    let last = Date.now();

    const watchdog = window.setInterval(() => {
      const current = Date.now();

      if (Math.abs(current - last - 1_000) >= 5_000) refresh();

      last = current;
    }, 1_000);

    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(watchdog);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return now;
}
