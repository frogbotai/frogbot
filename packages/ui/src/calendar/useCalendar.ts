'use client';

import { TZDate } from '@date-fns/tz';
import type { DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/core';
import { addDays } from 'date-fns';
import { useRef, useState } from 'react';

import { usePendingOverrides } from '../hooks/use-pending-overrides.js';
import {
  type CalendarEvent,
  type CalendarMode,
  type CalendarRange,
  dayKey,
  expandToCells,
  getFloatingRange,
  getVisibleRange,
  parseCalendarDate,
  snapTo,
  stepCalendarDate,
} from './core/index.js';
import { isMultiDay } from './core/layout/allDay.js';

/** Where a drop lands: a `day` cell keeps the event's time of day, a `time` slot sets its start. */
export type CalendarPlacement = { end: string; key: string; kind: 'day' | 'time'; start: string };

/** How a move is read: the grid's zone, the day cell the drag began in, and which values are date-only. */
export type CalendarMoveOptions = {
  dateOnly?: boolean;
  endDateOnly?: boolean;
  from?: string;
  timeZone?: string;
};

export type CalendarDropData = {
  slotAt?: (clientX: number, clientY: number) => CalendarPlacement | null;
};

export type CalendarChange<T> = { end: string; event: T; start: string };

export type CalendarCreate = { end: string; start: string };

export type CalendarResizeEdge = 'end' | 'start';

export type UseCalendarProps<T extends CalendarEvent> = {
  canEdit?: (event: T) => boolean;
  /** Whether events can be resized. Turn it off when there is no end to save. */
  canResize?: boolean;
  date: string;
  /** Events are dates without a time, stored at 12:00 UTC: they show all day on their UTC date. */
  dateOnly?: boolean;
  /** The end is a date without a time too. Without it, a date-only event's end keeps its time. */
  endDateOnly?: boolean;
  events: T[];
  getId?: (event: T) => string;
  /** The language for titles, day names and times, such as the admin's `en-US`; default `en-US`. */
  locale?: string;
  mode: CalendarMode;
  onCreate?: (range: CalendarCreate) => Promise<void> | void;
  onMove?: (change: CalendarChange<T>) => Promise<void> | void;
  onNavigate?: (date: string) => void;
  /** Opens day mode at a date in one step; without it the calendar sets the mode, then the date. */
  onOpenDay?: (date: string) => void;
  onResize?: (change: CalendarChange<T>) => Promise<void> | void;
  onSetMode?: (mode: CalendarMode) => void;
  snap?: number;
  timeZone?: string;
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
};

/**
 * Whether an event is over at `now`. A date-only event lasts through its last date in the display
 * zone, so today's stays bright although it is stored at 12:00 UTC.
 */
export function hasEnded<T extends CalendarEvent>(
  event: T,
  now: number | null,
  { dateOnly = false, timeZone = 'UTC' }: { dateOnly?: boolean; timeZone?: string } = {},
): boolean {
  if (now === null) return false;

  const start = Date.parse(event.start);
  const end = Date.parse(event.end ?? event.start);

  if (!dateOnly) return end < now;

  return dayKey(end > start ? end - 60_000 : start, 'UTC') < dayKey(now, timeZone);
}

/**
 * Whether an event goes in the all-day row and as a bar in month: every date-only event, and a
 * timed one of about a day or more (`isMultiDay`, daylight-saving aware).
 */
export function isAllDayEvent<T extends CalendarEvent>(
  event: T,
  { dateOnly = false, timeZone = 'UTC' }: { dateOnly?: boolean; timeZone?: string } = {},
): boolean {
  if (dateOnly) return true;

  const start = Date.parse(event.start);
  const end = Date.parse(event.end ?? event.start);

  return isMultiDay(
    (end - start) / 60_000,
    end >= addDays(new TZDate(start, timeZone), 1).getTime(),
  );
}

/** The days a placement covers, as `yyyy-MM-dd` keys in the range: what the drop preview marks. */
export function placementDays(
  placement: CalendarPlacement | null,
  range: CalendarRange,
): Set<string> {
  if (!placement) return new Set();

  if (placement.kind === 'time') return new Set([placement.key]);

  return new Set(
    expandToCells([{ end: placement.end, id: 'placement', start: placement.start }], range).map(
      ({ cell }) => cell,
    ),
  );
}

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

function sameInstant(a: string, b: string): boolean {
  return Date.parse(a) === Date.parse(b);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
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

  const noon = (value: string) => `${dayKey(value, timeZone)}T12:00:00.000Z`;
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
  const snapped = snapTo(instant, snap, timeZone);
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

export function createCalendarRange(
  start: string,
  end: string,
  snap: number,
  timeZone = 'UTC',
  {
    dateOnly = false,
    endDateOnly = false,
  }: Pick<CalendarMoveOptions, 'dateOnly' | 'endDateOnly'> = {},
): CalendarCreate {
  const first = snapTo(start, snap, timeZone);
  const second = snapTo(end, snap, timeZone);
  const interval = snap * 60_000;
  const firstTime = Date.parse(first);
  const secondTime = Date.parse(second);
  const startTime = Math.min(firstTime, secondTime);
  const endTime = Math.max(firstTime, secondTime, startTime + interval);
  const noon = (instant: number) => `${dayKey(instant, timeZone)}T12:00:00.000Z`;

  return {
    end: endDateOnly ? noon(Math.max(startTime, endTime - 1)) : new Date(endTime).toISOString(),
    start: dateOnly ? noon(startTime) : new Date(startTime).toISOString(),
  };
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

export function useCalendar<T extends CalendarEvent>({
  canEdit = () => true,
  canResize = true,
  date,
  dateOnly = false,
  endDateOnly = false,
  events,
  getId = (event) => event.id,
  mode,
  onCreate,
  onMove,
  onNavigate,
  onOpenDay,
  onResize,
  onSetMode,
  snap = 30,
  timeZone = 'UTC',
  weekStartsOn = 0,
}: UseCalendarProps<T>) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeHeight, setActiveHeight] = useState(0);
  const [placement, setPlacement] = useState<CalendarPlacement | null>(null);
  const placementRef = useRef<CalendarPlacement | null>(null);
  const { overrides, run } = usePendingOverrides<T, { end: string; start: string }>({
    getId,
    items: events,
    matches: (event, value) =>
      sameInstant(event.start, value.start) && sameInstant(event.end ?? event.start, value.end),
  });

  const displayedEvents = events.map((event) => {
    const override = overrides[getId(event)];

    return override ? { ...event, ...override } : event;
  });

  const zonedRange = getVisibleRange({ date, mode, timeZone, weekStartsOn });
  const range = dateOnly ? getFloatingRange(zonedRange) : zonedRange;
  const resizable = canResize && !dateOnly;
  const moveOptions = (from: unknown): CalendarMoveOptions => ({
    dateOnly,
    endDateOnly,
    from: typeof from === 'string' ? from : undefined,
    timeZone: range.timeZone,
  });

  const cells = expandToCells(displayedEvents, range);

  const place = (next: CalendarPlacement | null) => {
    placementRef.current = next;
    setPlacement(next);
  };

  const reset = () => {
    setActiveId(null);
    setActiveHeight(0);
    place(null);
  };

  const commit = async (
    change: CalendarChange<T>,
    handler: ((change: CalendarChange<T>) => Promise<void> | void) | undefined,
  ) => {
    await run(getId(change.event), { end: change.end, start: change.start }, () =>
      handler?.(change),
    );
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    const id = String(active.data.current?.eventId ?? active.id);
    const event = displayedEvents.find((candidate) => getId(candidate) === id);
    if (!event || !canEdit(event)) return;
    const rect = active.rect.current.initial ?? active.rect.current.translated;
    setActiveId(id);
    setActiveHeight(rect?.height ?? 0);
  };

  const onDragMove = (drag: DragMoveEvent) => {
    const id = String(drag.active.data.current?.eventId ?? drag.active.id);
    const event = displayedEvents.find((candidate) => getId(candidate) === id);
    const next = resolveCalendarDrop(drag.over?.data.current, getCalendarPointerPosition(drag));
    if (!event || !canEdit(event)) return place(null);
    const options = moveOptions(drag.active.data.current?.cell);

    place(
      next && !isCalendarNoopDrop(event, next, options)
        ? { ...moveCalendarEvent(event, next, options), key: next.key, kind: next.kind }
        : null,
    );
  };

  const onDragCancel = reset;
  const onDragEnd = async (drag: DragEndEvent) => {
    const { active, over } = drag;
    const id = String(active.data.current?.eventId ?? active.id);
    const event = displayedEvents.find((candidate) => getId(candidate) === id);
    const resolved = resolveCalendarDrop(over?.data.current, getCalendarPointerPosition(drag));
    const dropped = placementRef.current ?? resolved;
    const options = moveOptions(active.data.current?.cell);
    reset();
    if (
      over &&
      dropped &&
      event &&
      canEdit(event) &&
      !isCalendarNoopDrop(event, dropped, options)
    ) {
      await commit(moveCalendarEvent(event, dropped, options), onMove);
    }
  };

  const resize = async (event: T, edge: CalendarResizeEdge, instant: string) => {
    if (!resizable || !canEdit(event)) return;

    await commit(
      resizeCalendarEvent({ edge, event, instant, snap, timeZone: range.timeZone }),
      onResize,
    );
  };

  const create = async (start: string, end: string) => {
    await onCreate?.(
      createCalendarRange(start, end, snap, range.timeZone, { dateOnly, endDateOnly }),
    );
  };

  const navigate = (direction: 'next' | 'previous' | 'today') => {
    if (direction === 'today') return onNavigate?.(new Date().toISOString());

    onNavigate?.(
      stepCalendarDate({ date, direction: direction === 'next' ? 1 : -1, mode, timeZone }),
    );
  };

  const openDay = (day: string) => {
    const date = new Date(parseCalendarDate(day, timeZone).getTime()).toISOString();

    if (onOpenDay) return onOpenDay(date);

    onSetMode?.('day');
    onNavigate?.(date);
  };

  return {
    activeHeight,
    activeId,
    cells,
    events: displayedEvents,
    handlers: { create, onDragCancel, onDragEnd, onDragMove, onDragStart, resize },
    navigate,
    openDay,
    placement,
    range,
    resizable,
    setMode: onSetMode,
  };
}
