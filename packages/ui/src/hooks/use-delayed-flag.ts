'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * True once `active` has lasted `delay` ms, then held for at least `hold` ms, so a fast load never
 * flashes a skeleton and a shown one never blinks away.
 */
export function useDelayedFlag(active: boolean, delay: number, hold = 0): boolean {
  const [shown, setShown] = useState(false);
  const since = useRef(0);
  const live = useRef(active);

  live.current = active;

  useEffect(() => {
    if (active && !shown) {
      const timer = window.setTimeout(() => {
        if (!live.current) return;
        since.current = Date.now();
        setShown(true);
      }, delay);

      return () => window.clearTimeout(timer);
    }

    if (!active && shown) {
      const left = hold - (Date.now() - since.current);

      if (left <= 0) {
        setShown(false);

        return;
      }

      const timer = window.setTimeout(() => setShown(false), left);

      return () => window.clearTimeout(timer);
    }

    return undefined;
  }, [active, delay, hold, shown]);

  return hold ? shown : active && shown;
}
