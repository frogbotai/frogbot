'use client';

import type { CSSProperties, PointerEvent, ReactNode } from 'react';

import { Skeleton } from '../components/skeleton.js';
import type { TimelineItem } from './core.js';
import { BAR_GAP } from './labels.js';
import type { TimelineTicks } from './ticks.js';
import { getSkeletonBars, percent, ROW_HEIGHT, TRACK_PADDING } from './trackGeometry.js';
import type { TimelineBarLayout } from './useTimelineLayout.js';
import { isInWindow, type TimelineWindow } from './window.js';

type TrackContentProps<T extends TimelineItem> = {
  area: TimelineWindow | undefined;
  band: string;
  bars: TimelineBarLayout<T>[];
  children: ReactNode;
  days: number;
  folded: boolean;
  height: number;
  loading: boolean;
  measured: boolean;
  top: number;
};

function TrackContent<T extends TimelineItem>({
  area,
  band,
  bars,
  children,
  days,
  folded,
  height,
  loading,
  measured,
  top,
}: TrackContentProps<T>) {
  if (loading) {
    return getSkeletonBars(band, days).map(({ first, length }, row) => (
      <Skeleton
        className="frog-timeline__skeleton"
        key={row}
        style={{
          left: percent(first, days),
          top: TRACK_PADDING + row * ROW_HEIGHT,
          width: `calc(${percent(length, days)} - ${BAR_GAP}px)`,
        }}
      />
    ));
  }

  if (!measured) return null;
  if (!folded) return children;

  return bars
    .filter((bar) =>
      isInWindow(area, {
        bottom: top + height,
        left: bar.left,
        right: bar.left + bar.width,
        top,
      }),
    )
    .map((bar) => (
      <span
        aria-hidden="true"
        className="frog-timeline__density"
        key={bar.item.id}
        style={
          {
            '--frog-timeline-bar-color': bar.item.color,
            transform: `translateX(${bar.left}px)`,
            width: bar.width,
          } as CSSProperties
        }
      />
    ));
}

/**
 * A band's track with its gridlines. It holds skeletons while the first records load, a strip of the
 * bars' days when the band is folded, and `children` otherwise.
 */
export function TimelineTrack<T extends TimelineItem>({
  creatable,
  lines,
  onClick,
  onPointerDown,
  onPointerLeave,
  onPointerMove,
  row,
  ...content
}: TrackContentProps<T> & {
  /** A press on empty track creates, which the cursor shows. */
  creatable: boolean;
  lines: TimelineTicks['lines'];
  onClick?: () => void;
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
  onPointerMove?: (event: PointerEvent<HTMLElement>) => void;
  /** The first of the band's two grid rows, as in `TimelineBandLabel`. */
  row: number;
}) {
  const { band, days, folded, height } = content;

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- the band's chevron button is the keyboard path
    <div
      className={`frog-timeline__track${folded ? ' frog-timeline__track--collapsed' : ''}${creatable ? ' frog-timeline__track--create' : ''}`}
      data-band={band}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerLeave={onPointerLeave}
      onPointerMove={onPointerMove}
      style={
        {
          '--frog-timeline-band-row': row,
          '--frog-timeline-track-row': row + 1,
          height,
        } as CSSProperties
      }
    >
      {lines.map((line) => (
        <span
          className="frog-timeline__line"
          data-faint={line.faint ? '' : undefined}
          key={line.first}
          style={{ left: percent(line.first, days) }}
        />
      ))}
      <TrackContent {...content} />
    </div>
  );
}
