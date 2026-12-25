import { TZDate } from '@date-fns/tz';
import type { DragEndEvent, DragMoveEvent } from '@dnd-kit/core';
import { addDays } from 'date-fns';

import { type CalendarEvent, dateOnlyValue, dayKey, daysBetween, snapWall } from './core/index.js';
import type {
  CalendarChange,
  CalendarDropData,
  CalendarMoveOptions,
  CalendarPlacement,
  CalendarResizeEdge,
} from './useCalendar.js';

export function getCalendarPointerPosition({
  activatorEvent,
  delta,
}: Pick<DragMoveEvent | DragEndEvent, 'activatorEvent' | 'delta'>) {
  const event = activatorEvent as {
    clientX?: number;
    clientY?: number;
    touches?: { clientX: number; clientY: number }[];
  } | null;

  const x = event?.clientX ?? event?.touches?.[0]?.clientX;
  const y = event?.clientY ?? event?.touches?.[0]?.clientY;

  return x === undefined || y === undefined ? null : { x: x + delta.x, y: y + delta.y };
}

export function resolveCalendarDrop(
  data: CalendarDropData | undefined,
  point: { x: number; y: number } | null,
): CalendarPlacement | null {
  return point && data?.slotAt ? data.slotAt(point.x, point.y) : null;
}

/** Whether a range is the one the event already has; an event without an end ends at its start. */
export function sameRange(range: { end: string; start: string }, event: CalendarEvent): boolean {
  return (
    Date.parse(range.start) === Date.parse(event.start) &&
    Date.parse(range.end) === Date.parse(event.end ?? event.start)
  );
}

export function moveCalendarEvent<T extends CalendarEvent>(
  event: T,
  placement: CalendarPlacement,
  { dateOnly = false, endDateOnly = false, from, timeZone = 'UTC' }: CalendarMoveOptions = {},
): CalendarChange<T> {
  if (placement.kind === 'time' && !dateOnly) {
    const duration = Date.parse(event.end ?? event.start) - Date.parse(event.start);
    const start = new Date(placement.start).toISOString();

    return { end: new Date(Date.parse(start) + duration).toISOString(), event, start };
  }

  const days = daysBetween(from ?? dayKey(event.start, timeZone), placement.key);
  const shift = (value: string) =>
    new Date(addDays(new TZDate(Date.parse(value), timeZone), days).getTime()).toISOString();

  const noon = (value: string) => dateOnlyValue(dayKey(value, timeZone));
  const start = dateOnly ? noon(shift(event.start)) : shift(event.start);
  if (!event.end) return { end: start, event, start };
  const end = endDateOnly ? noon(shift(event.end)) : shift(event.end);

  return { end, event, start };
}

export function resizeCalendarEvent<T extends CalendarEvent>({
  edge,
  event,
  instant,
  snap,
  timeZone = 'UTC',
}: {
  edge: CalendarResizeEdge;
  event: T;
  instant: string;
  snap: number;
  timeZone?: string;
}): CalendarChange<T> {
  const interval = snap * 60_000;
  const originalStart = new Date(event.start).toISOString();
  const originalEnd = new Date(event.end ?? event.start).toISOString();
  const snapped = new Date(snapWall(Date.parse(instant), timeZone, snap)).toISOString();
  const start =
    edge === 'start'
      ? new Date(Math.min(Date.parse(snapped), Date.parse(originalEnd) - interval)).toISOString()
      : originalStart;

  const end =
    edge === 'end'
      ? new Date(Math.max(Date.parse(snapped), Date.parse(originalStart) + interval)).toISOString()
      : originalEnd;

  return { end, event, start };
}

export function isCalendarNoopDrop<T extends CalendarEvent>(
  event: T,
  placement: CalendarPlacement,
  { from, timeZone = 'UTC' }: CalendarMoveOptions = {},
): boolean {
  return placement.kind === 'day'
    ? placement.key === (from ?? dayKey(event.start, timeZone))
    : Date.parse(event.start) === Date.parse(placement.start);
}
