'use client';

import { useEffect, useRef, useState } from 'react';

/** `value`, updated at most once every `ms`; the last change always lands. */
export function useThrottled<T>(value: T, ms: number): T {
  const [throttled, setThrottled] = useState(value);
  const last = useRef(0);

  useEffect(() => {
    const timer = setTimeout(
      () => {
        last.current = Date.now();
        setThrottled(value);
      },
      Math.max(0, last.current + ms - Date.now()),
    );

    return () => clearTimeout(timer);
  }, [value, ms]);

  return throttled;
}
