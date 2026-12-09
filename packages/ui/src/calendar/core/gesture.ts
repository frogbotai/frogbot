import { TZDate } from '@date-fns/tz';
import { addDays } from 'date-fns';

import { dayKey, snapWall, wallTimeToInstant } from './index.js';

/** Pixels a press must travel before it becomes a drag; less is a click (§7). */
export const GESTURE_THRESHOLD_PX = 4;

/** The step Alt (Option) snaps to while dragging, in minutes. */
export const FINE_SNAP = 5;

/** The step Shift snaps to while dragging, in minutes. */
export const COARSE_SNAP = 60;

/** Minutes a click-created event lasts when the calendar sets none (decision 7). */
export const DEFAULT_DURATION = 30;

/** Minutes create, move and resize snap to when the calendar sets none. */
export const DEFAULT_SNAP = 15;

export type SnapKeys = { alt: boolean; shift: boolean };

/** Whether a press at `from` has moved far enough to `to` to be a drag. */
export function isDrag(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) >= GESTURE_THRESHOLD_PX;
}

/** The snap step for the held keys: Alt is fine (5), Shift is coarse (60), else the calendar's. */
export function snapStep(snap: number, keys: SnapKeys): number {
  if (keys.alt) return FINE_SNAP;

  return keys.shift ? COARSE_SNAP : snap;
}

/**
 * The range a drag to create covers in one day column (§8.2): both ends snapped in the display
 * zone, ordered, at least one step long, and kept inside the day.
 */
export function createDraft({
  anchor,
  day,
  pointer,
  step,
  timeZone,
}: {
  anchor: number;
  day: string;
  pointer: number;
  step: number;
  timeZone: string;
}): { end: number; start: number } {
  const dayStart = wallTimeToInstant(day, 0, timeZone);
  const dayEnd = wallTimeToInstant(day, 1_440, timeZone);
  const clamp = (instant: number) => Math.min(dayEnd, Math.max(dayStart, instant));
  const a = clamp(snapWall(anchor, timeZone, step));
  const b = clamp(snapWall(pointer, timeZone, step));
  const start = Math.min(Math.min(a, b), dayEnd - step * 60_000);
  const end = Math.max(a, b, start + step * 60_000);

  return { end, start };
}

/** The range a click creates: the snapped time, lasting `duration` minutes (113). */
export function clickRange({
  at,
  duration,
  step,
  timeZone,
}: {
  at: number;
  duration: number;
  step: number;
  timeZone: string;
}): { end: number; start: number } {
  const start = snapWall(at, timeZone, step);

  return { end: start + duration * 60_000, start };
}

/** A length of time as people say it: `30 m`, `1 h`, `1 h 30 m`. */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (!hours) return `${rest} m`;

  return rest ? `${hours} h ${rest} m` : `${hours} h`;
}

/**
 * Where a moved event starts (§8.2 rule 2): the time under the pointer, less where in the event it
 * was grabbed, snapped in the display zone. The grab is kept from the press, so a chip grabbed at
 * its middle stays under the pointer at its middle.
 */
export function moveStart({
  grab,
  pointer,
  step,
  timeZone,
}: {
  /** Milliseconds from the event's start to the pointer at the press. */
  grab: number;
  pointer: number;
  step: number;
  timeZone: string;
}): number {
  return snapWall(pointer - grab, timeZone, step);
}

const DAY_MS = 86_400_000;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * The first and last day a bar covers, `yyyy-MM-dd`: a timed end at midnight ends the day before.
 */
export function barDays(
  event: { end?: string; start: string },
  {
    dateOnly = false,
    endDateOnly = false,
    timeZone,
  }: { dateOnly?: boolean; endDateOnly?: boolean; timeZone: string },
): [string, string] {
  const start = Date.parse(event.start);
  const end = Date.parse(event.end ?? event.start);
  const endZone = endDateOnly ? 'UTC' : timeZone;

  return [
    dayKey(start, dateOnly ? 'UTC' : timeZone),
    endDateOnly || end <= start ? dayKey(end, endZone) : dayKey(end - 60_000, endZone),
  ];
}

/**
 * A multi-day bar stretched by one end to `day` (128): whole days, at least one, clamped and never
 * swapped. Timed values keep their time of day and move by days in the zone; date-only values
 * save noon UTC.
 */
export function resizeDays({
  dateOnly = false,
  day,
  edge,
  endDateOnly = false,
  event,
  timeZone,
}: {
  dateOnly?: boolean;
  /** The day under the pointer, `yyyy-MM-dd`. */
  day: string;
  edge: 'end' | 'start';
  endDateOnly?: boolean;
  event: { end?: string; start: string };
  timeZone: string;
}): { end: string; start: string } {
  const startZone = dateOnly ? 'UTC' : timeZone;
  const endZone = endDateOnly ? 'UTC' : timeZone;
  const start = Date.parse(event.start);
  const end = Date.parse(event.end ?? event.start);
  const [firstDay, lastDay] = barDays(event, { dateOnly, endDateOnly, timeZone });

  const shift = (instant: number, zone: string, days: number, noon: boolean) => {
    const moved = addDays(new TZDate(instant, zone), days).getTime();

    return noon ? `${dayKey(moved, 'UTC')}T12:00:00.000Z` : new Date(moved).toISOString();
  };

  const dayEdge = (key: string, zone: string, days: number) =>
    addDays(new TZDate(wallTimeToInstant(key, 0, zone), zone), days).getTime();

  const noonDays = dateOnly && endDateOnly;

  if (edge === 'end') {
    const target = day < firstDay ? firstDay : day;
    const moved = shift(end, endZone, daysBetween(lastDay, target), endDateOnly);
    const floor = noonDays
      ? `${firstDay}T12:00:00.000Z`
      : new Date(dayEdge(firstDay, startZone, 1)).toISOString();

    const fits = noonDays ? Date.parse(moved) >= start : Date.parse(moved) > start;

    return { end: fits ? moved : floor, start: event.start };
  }

  const target = day > lastDay ? lastDay : day;
  const moved = shift(start, startZone, daysBetween(firstDay, target), dateOnly);
  const floor = noonDays
    ? `${lastDay}T12:00:00.000Z`
    : new Date(dayEdge(lastDay, endZone, 0)).toISOString();

  const fits = noonDays ? Date.parse(moved) <= end : Date.parse(moved) < end;

  return { end: event.end ?? event.start, start: fits ? moved : floor };
}

/** A bar's days as a pill reads them: `Dec 7 – 11 · 5 days`; a range across New Year adds the years. */
export function dayRangeLabel(first: string, last: string, locale: string): string {
  const from = new Date(`${first}T12:00:00Z`);
  const to = new Date(`${last}T12:00:00Z`);
  const count = daysBetween(first, last) + 1;
  const range = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).formatRange(from, to);

  return `${range.replace(/\s+/g, ' ')} · ${count} ${count === 1 ? 'day' : 'days'}`;
}
