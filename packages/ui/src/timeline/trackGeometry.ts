import type { CSSProperties } from 'react';

import type { GesturePoint } from '../calendar/useGesture.js';
import type { TimelineEdge, TimelineRange } from './core.js';

/** A bar row's height, the track's padding above and below its rows, and a bar's height, in px. */
export const ROW_HEIGHT = 32;
export const TRACK_PADDING = 6;
export const BAR_HEIGHT = 26;
export const HEADER_HEIGHT = 44;
const COLLAPSED_HEIGHT = 32;

/** A band's height in px: a 32px strip when folded, else its rows with padding. */
export function bandHeight(rows: number, collapsed: boolean): number {
  return collapsed ? COLLAPSED_HEIGHT : Math.max(1, rows) * ROW_HEIGHT + TRACK_PADDING * 2;
}

/** Three skeleton bars for a band, at offsets and lengths (2 to 6 days) fixed by its key. */
export function getSkeletonBars(key: string, days: number): { first: number; length: number }[] {
  let seed = [...key].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7);
  const next = () => {
    seed = (seed * 1_103_515_245 + 12_345) >>> 0;

    return seed / 2 ** 32;
  };

  return [0, 1, 2].map((row) => {
    const length = Math.min(days, 2 + Math.floor(next() * 5));
    const first = Math.floor(((row + next()) / 3) * Math.max(1, days - length));

    return { first, length };
  });
}

/** A share of the range's days as a CSS percentage. */
export const percent = (value: number, days: number) => `${(value / days) * 100}%`;

/** The custom properties that place the weekend stripe for the range's first weekday. */
export function weekendStripe(range: TimelineRange, weekend: [number, number]): CSSProperties {
  const firstWeekday = new Date(`${range.days[0]}T12:00:00Z`).getUTCDay();
  const offset = (weekend[0] - firstWeekday + 7) % 7;
  const [a, b, c] = offset === 6 ? [1, 6, 7] : [0, offset, offset + 2];

  return {
    '--frog-timeline-weekend-a': a,
    '--frog-timeline-weekend-b': b,
    '--frog-timeline-weekend-c': c,
  } as CSSProperties;
}

/** A bar's class names, and the edges it can be resized by: none when clipped or not editable. */
export function barParts({
  bar,
  dragging,
  editable,
  extra,
  resizable,
}: {
  bar: { clippedEnd?: boolean; clippedStart?: boolean };
  dragging: boolean;
  editable: boolean;
  extra?: string;
  resizable: boolean;
}): { classes: string; edges: TimelineEdge[] } {
  const edges: TimelineEdge[] =
    editable && resizable
      ? [
          ...(bar.clippedStart ? [] : (['start'] as const)),
          ...(bar.clippedEnd ? [] : (['end'] as const)),
        ]
      : [];

  const classes = [
    'frog-timeline__bar',
    editable ? 'frog-timeline__bar--editable' : '',
    dragging ? 'frog-timeline__bar--dragging' : '',
    bar.clippedStart ? 'frog-timeline__bar--clipped-start' : '',
    bar.clippedEnd ? 'frog-timeline__bar--clipped-end' : '',
    extra ?? '',
  ];

  return { classes: classes.filter(Boolean).join(' '), edges };
}

/**
 * The scroll box's on-screen box without the sticky band column, where bars show: the edges a
 * drag scrolls the timeline from. Undefined before the box exists.
 */
export function visibleTrack(scroller: HTMLElement | null) {
  if (!scroller) return undefined;

  const box = scroller.getBoundingClientRect();
  const label = scroller.querySelector<HTMLElement>('.frog-timeline__track')?.offsetLeft ?? 0;

  return { bottom: box.bottom, left: box.left + label, right: box.right, top: box.top };
}

/** Whether a press has moved far enough sideways to be a drag: 4px for a mouse, 8px for a finger. */
export const sidewaysDrag = (touch: boolean) => (from: GesturePoint, to: GesturePoint) =>
  Math.abs(to.x - from.x) >= (touch ? 8 : 4);
