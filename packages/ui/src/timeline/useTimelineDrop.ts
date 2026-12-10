'use client';

import { type RefObject, useLayoutEffect, useRef, useState } from 'react';

import type { TimelineDateOnly, TimelineMode, TimelineRange } from './core.js';
import { createSpan, createTimelineRange, type TimelineCreateRange } from './create.js';
import { ROW_HEIGHT, TRACK_PADDING } from './trackGeometry.js';

/** Where an outside drag would land: the band, the row under the pointer and the days it covers. */
export type TimelineDrop = { band: string; first: number; last: number; row: number };

/** The band and dates an outside drag would save if dropped now. */
export type TimelineDropTarget = { band: string; range: TimelineCreateRange };

/** The band track under a point, and the day and row in it, or undefined off the tracks. */
export function locateTimelineDrop({
  days,
  grid,
  mode,
  x,
  y,
}: {
  days: number;
  grid: HTMLElement;
  mode: TimelineMode;
  x: number;
  y: number;
}): TimelineDrop | undefined {
  const track = [...grid.querySelectorAll<HTMLElement>('.frog-timeline__track')].find((item) => {
    const box = item.getBoundingClientRect();

    return y >= box.top && y < box.bottom && x >= box.left && x < box.right;
  });

  if (!track || !days) return undefined;
  const box = track.getBoundingClientRect();
  const dayWidth = box.width / days;
  const day = Math.min(days - 1, Math.max(0, Math.floor((x - box.left) / dayWidth)));
  const row = Math.max(0, Math.floor((y - box.top - TRACK_PADDING) / ROW_HEIGHT));

  return { band: track.dataset.band ?? '', ...createSpan(day, undefined, mode), row };
}

/**
 * Follows an outside drag over the timeline, such as a row from the Unscheduled tray: the mode's
 * create length (310) from the day under the pointer, in the band under it. Reports each new
 * target, and undefined once the pointer leaves the tracks or the drag ends.
 */
export function useTimelineDrop({
  dateOnly,
  dropping,
  mode,
  onDropTarget,
  range,
  tracks,
}: {
  dateOnly?: TimelineDateOnly;
  dropping?: { x: number; y: number };
  mode: TimelineMode;
  onDropTarget?: (target: TimelineDropTarget | undefined) => void;
  range: TimelineRange;
  /** The timeline's grid, holding its band tracks. */
  tracks: RefObject<HTMLElement | null>;
}): TimelineDrop | undefined {
  const [drop, setDrop] = useState<TimelineDrop>();
  const report = useRef(onDropTarget);
  report.current = onDropTarget;
  const days = range.days.length;
  const x = dropping?.x;
  const y = dropping?.y;

  useLayoutEffect(() => {
    const element = tracks.current;
    const next =
      element && x !== undefined && y !== undefined
        ? locateTimelineDrop({ days, grid: element, mode, x, y })
        : undefined;

    setDrop((current) =>
      current?.band === next?.band &&
      current?.first === next?.first &&
      current?.row === next?.row &&
      current?.last === next?.last
        ? current
        : next,
    );
  }, [days, mode, tracks, x, y]);

  const first = drop?.first;
  const last = drop?.last;
  const band = drop?.band;
  const origin = range.days[0];

  useLayoutEffect(() => {
    report.current?.(
      band === undefined || first === undefined || last === undefined
        ? undefined
        : { band, range: createTimelineRange({ first, last }, range, dateOnly) },
    );
  }, [band, first, last, origin, range.timeZone, dateOnly?.end, dateOnly?.start]);

  return drop;
}
