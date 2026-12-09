'use client';

import { useEffect, useState } from 'react';

/** `value` once it has stayed true for `delay` ms, so a quick flag never flashes; false at once. */
export function useDelayed(value: boolean, delay: number): boolean {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!value) {
      setShown(false);

      return;
    }

    const timer = window.setTimeout(() => setShown(true), delay);

    return () => window.clearTimeout(timer);
  }, [delay, value]);

  return value && shown;
}
