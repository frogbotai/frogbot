import { snapWall, wallTimeToInstant } from './index.js';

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
