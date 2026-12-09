'use client';

import type { TimelineTick, TimelineTicks } from './ticks.js';

const percent = (value: number, days: number) => `${(value / days) * 100}%`;

function Row({ days, row, ticks }: { days: number; row: 'bottom' | 'top'; ticks: TimelineTick[] }) {
  return (
    <div className={`frog-timeline__scale-row frog-timeline__scale-row--${row}`}>
      {ticks.map((tick) => (
        <span
          className="frog-timeline__tick"
          data-weekend={tick.weekend ? '' : undefined}
          key={tick.first}
          style={{ left: percent(tick.first, days), width: percent(tick.span, days) }}
        >
          <span className="frog-timeline__tick-label">{tick.label}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * The timeline's two-row date header: the wider unit on top, its label kept at the left edge while
 * the track scrolls, the narrower one below with the today pill and the hovered bar's days.
 */
export function TimelineScale({
  active = false,
  days,
  hovered,
  now,
  ticks,
}: {
  /** Tints `hovered` more strongly, as while a drag or a create is under way. */
  active?: boolean;
  days: number;
  /** The hovered bar's first and last day, tinted in the header. */
  hovered?: { first: number; last: number };
  /** Where the today pill sits, in days, and its text. */
  now?: { label: string; offset: number };
  ticks: TimelineTicks;
}) {
  return (
    <div className="frog-timeline__scale">
      <Row days={days} row="top" ticks={ticks.top} />
      <Row days={days} row="bottom" ticks={ticks.bottom} />
      {hovered ? (
        <span
          aria-hidden="true"
          className="frog-timeline__scale-hover"
          data-active={active ? '' : undefined}
          style={{
            left: percent(hovered.first, days),
            width: percent(hovered.last - hovered.first + 1, days),
          }}
        />
      ) : null}
      {now ? (
        <span className="frog-timeline__now-pill" style={{ left: percent(now.offset, days) }}>
          {now.label}
        </span>
      ) : null}
    </div>
  );
}
