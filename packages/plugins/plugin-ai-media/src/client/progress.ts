'use client';

import { useEffect, useState } from 'react';

const POINTS: readonly (readonly [number, number])[] = [
  [0, 3],
  [0.1, 25],
  [0.55, 58],
  [0.85, 88],
  [1, 90],
];

const EXPECTED_MS = 45_000;
const TICK_MS = 500;

/**
 * Time-based progress for a generation that reports none: fast at first, 90% at 45 seconds, then
 * creeping toward 99 and never reaching 100.
 */
export function progressAt(elapsedMs: number, expectedMs = EXPECTED_MS): number {
  const t = Math.max(0, elapsedMs / expectedMs);

  if (t >= 1) return Math.min(99, Math.floor(90 + 10 * (1 - Math.exp(-1.5 * (t - 1)))));

  for (let index = 1; index < POINTS.length; index++) {
    const [x1, y1] = POINTS[index];

    if (t <= x1) {
      const [x0, y0] = POINTS[index - 1];

      return Math.floor(y0 + ((t - x0) / (x1 - x0)) * (y1 - y0));
    }
  }

  return 90;
}

/** The progress of a generation started at `startedAt`, ticking every 500 ms while the tab shows. */
export function useProgress(startedAt: number, running: boolean, expectedMs?: number): number {
  const [now, setNow] = useState(startedAt);

  useEffect(() => {
    if (!running) return;

    let timer: ReturnType<typeof setInterval> | undefined;

    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };

    const start = () => {
      setNow(Date.now());
      if (timer === undefined) timer = setInterval(() => setNow(Date.now()), TICK_MS);
    };

    const onVisibility = () => (document.hidden ? stop() : start());

    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [running]);

  return progressAt(now - startedAt, expectedMs);
}
