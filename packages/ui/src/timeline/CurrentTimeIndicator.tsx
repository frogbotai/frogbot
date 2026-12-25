'use client';

import { percent } from './trackGeometry.js';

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
            left: percent(column, days),
            width: percent(1, days),
          }}
        />
      )}
      <span
        aria-hidden="true"
        className="frog-timeline__now"
        style={{ gridRow, left: percent(offset, days) }}
      />
    </>
  );
}
