'use client';

import { TZDate } from '@date-fns/tz';
import type { DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/core';
import { addDays } from 'date-fns';
import { useEffect, useRef, useState } from 'react';

import { usePendingOverrides } from '../hooks/use-pending-overrides.js';
import { DEFAULT_SNAP, moveStart, snapStep } from './core/gesture.js';
import {
  type CalendarEvent,
  type CalendarMode,
  type CalendarRange,
  classifyEvent,
  dayKey,
  expandToCells,
  getFloatingRange,
  getVisibleRange,
  parseCalendarDate,
  snapWall,
  stepCalendarDate,
  wallTimeToInstant,
} from './core/index.js';
import { cancelDrag, useSnapKeys } from './useGesture.js';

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
  /** Minutes a click on empty time grid creates (113). @default 30 */
  defaultDuration?: number;
  /** The days week mode shows: 7, or 3 on a calendar narrower than 720 px (`shownDays`). */
  days?: number;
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
  /** Minutes create, move and resize snap to; Alt snaps to 5 and Shift to 60. @default 15 */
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
 * Whether an event goes in the all-day row and as a bar in month: every date-only event, a timed
 * one of about a day or more, and one that fills its whole day (`classifyEvent`).
 */
export function isAllDayEvent<T extends CalendarEvent>(
  event: T,
  { dateOnly = false, timeZone = 'UTC' }: { dateOnly?: boolean; timeZone?: string } = {},
): boolean {
  return classifyEvent(event, { dateOnly, timeZone }) === 'allDay';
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
  const interval = snap * 60_000;
  const firstTime = snapWall(Date.parse(start), timeZone, snap);
  const secondTime = snapWall(Date.parse(end), timeZone, snap);
  const startTime = Math.min(firstTime, secondTime);
  const endTime = Math.max(firstTime, secondTime, startTime + interval);
  const noon = (instant: number) => `${dayKey(instant, timeZone)}T12:00:00.000Z`;

  return {
    end: endDateOnly ? noon(Math.max(startTime, endTime - 1)) : new Date(endTime).toISOString(),
    start: dateOnly ? noon(startTime) : new Date(startTime).toISOString(),
  };
}

/**
 * The range a click on an empty month or all-day cell creates (113): the whole day, `00:00 → 00:00`
 * in the zone, or noon UTC for date-only values.
 */
export function createCalendarDay(
  day: string,
  timeZone = 'UTC',
  {
    dateOnly = false,
    endDateOnly = false,
  }: Pick<CalendarMoveOptions, 'dateOnly' | 'endDateOnly'> = {},
): CalendarCreate {
  const noon = `${day}T12:00:00.000Z`;
  const start = new Date(wallTimeToInstant(day, 0, timeZone)).toISOString();
  const end = new Date(wallTimeToInstant(day, 1_440, timeZone)).toISOString();

  return { end: endDateOnly ? noon : end, start: dateOnly ? noon : start };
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
  days,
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
  snap = DEFAULT_SNAP,
  timeZone = 'UTC',
  weekStartsOn = 0,
}: UseCalendarProps<T>) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overTime, setOverTime] = useState(false);
  const grab = useRef<number | null>(null);
  const lastMove = useRef<DragMoveEvent | null>(null);
  const keys = useSnapKeys(() => {
    if (lastMove.current) onDragMove(lastMove.current);
  });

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

  const zonedRange = getVisibleRange({ date, days, mode, timeZone, weekStartsOn });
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
    setOverTime(false);
    grab.current = null;
    lastMove.current = null;
    place(null);
  };

  const grabOffset = (
    drag: DragMoveEvent | DragEndEvent,
    data: CalendarDropData | undefined,
    event: T,
  ) => {
    const pressed = resolveCalendarDrop(
      data,
      getCalendarPointerPosition({ ...drag, delta: { x: 0, y: 0 } }),
    );

    const cell = drag.active.data.current?.cell;

    if (
      !pressed ||
      typeof cell !== 'string' ||
      isAllDayEvent(event, { timeZone: range.timeZone })
    ) {
      return 0;
    }

    const wall = new TZDate(Date.parse(pressed.start), range.timeZone);
    const minutes = wall.getHours() * 60 + wall.getMinutes() + wall.getSeconds() / 60;

    return wallTimeToInstant(cell, minutes, range.timeZone) - Date.parse(event.start);
  };

  const resolve = (drag: DragMoveEvent | DragEndEvent, event: T): CalendarPlacement | null => {
    const data = drag.over?.data.current as CalendarDropData | undefined;
    const next = resolveCalendarDrop(data, getCalendarPointerPosition(drag));
    if (next?.kind !== 'time' || dateOnly) return next;

    if (grab.current === null) grab.current = grabOffset(drag, data, event);

    const step = snapStep(snap, keys.current);
    const start = moveStart({
      grab: grab.current,
      pointer: Date.parse(next.start),
      step,
      timeZone: range.timeZone,
    });

    return {
      ...next,
      end: new Date(start + step * 60_000).toISOString(),
      start: new Date(start).toISOString(),
    };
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
    lastMove.current = drag;
    const id = String(drag.active.data.current?.eventId ?? drag.active.id);
    const event = displayedEvents.find((candidate) => getId(candidate) === id);
    if (!event || !canEdit(event)) return place(null);
    const next = resolve(drag, event);
    setOverTime(next?.kind === 'time');
    const options = moveOptions(drag.active.data.current?.cell);

    place(
      next && !isCalendarNoopDrop(event, next, options)
        ? { ...moveCalendarEvent(event, next, options), key: next.key, kind: next.kind }
        : null,
    );
  };

  useEffect(() => {
    if (activeId === null) return;

    window.addEventListener('blur', cancelDrag);

    return () => window.removeEventListener('blur', cancelDrag);
  }, [activeId]);

  const onDragCancel = reset;
  const onDragEnd = async (drag: DragEndEvent) => {
    const { active, over } = drag;
    const id = String(active.data.current?.eventId ?? active.id);
    const event = displayedEvents.find((candidate) => getId(candidate) === id);
    const dropped = placementRef.current ?? (event ? resolve(drag, event) : null);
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

  const resize = async (event: T, edge: CalendarResizeEdge, instant: string, step = snap) => {
    if (!resizable || !canEdit(event)) return;

    const change = resizeCalendarEvent({
      edge,
      event,
      instant,
      snap: step,
      timeZone: range.timeZone,
    });

    if (
      sameInstant(change.start, event.start) &&
      sameInstant(change.end, event.end ?? event.start)
    ) {
      return;
    }

    await commit(change, onResize);
  };

  const create = async ({ end, start }: { end: number; start: number }) => {
    const noon = (instant: number) => `${dayKey(instant, range.timeZone)}T12:00:00.000Z`;

    await onCreate?.({
      end: endDateOnly ? noon(Math.max(start, end - 1)) : new Date(end).toISOString(),
      start: dateOnly ? noon(start) : new Date(start).toISOString(),
    });
  };

  const createDay = async (day: string) => {
    await onCreate?.(createCalendarDay(day, range.timeZone, { dateOnly, endDateOnly }));
  };

  const navigate = (direction: 'next' | 'previous' | 'today') => {
    if (direction === 'today') return onNavigate?.(new Date().toISOString());

    onNavigate?.(
      stepCalendarDate({
        date,
        days,
        direction: direction === 'next' ? 1 : -1,
        mode,
        timeZone,
      }),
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
    handlers: { create, createDay, onDragCancel, onDragEnd, onDragMove, onDragStart, resize },
    navigate,
    openDay,
    overTime,
    placement,
    range,
    resizable,
    setMode: onSetMode,
  };
}
