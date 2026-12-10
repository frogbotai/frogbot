'use client';

import { useEffect, useState } from 'react';

/**
 * The current time, ticking on each minute boundary and again whenever the tab comes back, so a
 * now line stays right after the laptop sleeps.
 */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let timer: number | undefined;

    const tick = () => {
      window.clearTimeout(timer);
      setNow(Date.now());
      timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000));
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };

    tick();
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return now;
}

/** The now line across every band, and today's faint column at day and week. */
export function CurrentTimeIndicator({
  column,
  days,
  offset,
  rows,
}: {
  /** Today's column index, tinted at day and week; undefined at wider modes. */
  column?: number;
  days: number;
  offset: number;
  /** The grid rows the bands take, two each, below the header. */
  rows: number;
}) {
  const gridRow = `2 / ${rows + 2}`;

  return (
    <>
      {column === undefined ? null : (
        <span
          aria-hidden="true"
          className="frog-timeline__today"
          style={{
            gridRow,
            left: `${(column / days) * 100}%`,
            width: `${100 / days}%`,
          }}
        />
      )}
      <span
        aria-hidden="true"
        className="frog-timeline__now"
        style={{ gridRow, left: `${(offset / days) * 100}%` }}
      />
    </>
  );
}
