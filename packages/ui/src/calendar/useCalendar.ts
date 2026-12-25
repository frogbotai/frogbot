'use client';

import { TZDate } from '@date-fns/tz';
import type { DragEndEvent, DragMoveEvent, DragOverEvent, DragStartEvent } from '@dnd-kit/core';
import { useEffect, useRef, useState } from 'react';

import { useChangeHold } from '../hooks/use-change-hold.js';
import { usePendingOverrides } from '../hooks/use-pending-overrides.js';
import { DEFAULT_SNAP, moveStart, snapStep } from './core/gesture.js';
import {
  type CalendarEvent,
  type CalendarMode,
  type CalendarRange,
  classifyEvent,
  dateOnlyValue,
  dayKey,
  expandToCells,
  getFloatingRange,
  getVisibleRange,
  parseCalendarDate,
  stepCalendarDate,
  wallTimeToInstant,
} from './core/index.js';
import { createCalendarDay } from './createRange.js';
import {
  getCalendarPointerPosition,
  isCalendarNoopDrop,
  moveCalendarEvent,
  resizeCalendarEvent,
  resolveCalendarDrop,
  sameInstant,
} from './moves.js';
import { cancelDrag, useLivePointer, useSnapKeys } from './useGesture.js';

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

export { createCalendarDay, createCalendarRange } from './createRange.js';
export {
  getCalendarPointerPosition,
  isCalendarNoopDrop,
  moveCalendarEvent,
  resizeCalendarEvent,
  resolveCalendarDrop,
} from './moves.js';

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

  useChangeHold(activeId !== null);
  const [overTime, setOverTime] = useState(false);
  const grab = useRef<number | null>(null);
  const lastMove = useRef<DragMoveEvent | null>(null);
  const held = useRef<{ cell: unknown; event: T } | null>(null);
  const live = useLivePointer();
  const keys = useSnapKeys(() => refreshMove());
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
    held.current = null;
    live.stop();
    place(null);
  };

  const heldFor = (active: DragStartEvent['active']) => {
    if (held.current) return held.current;
    const id = String(active.data.current?.eventId ?? active.id);
    const event = displayedEvents.find((candidate) => getId(candidate) === id);

    return event ? { cell: active.data.current?.cell, event } : null;
  };

  const pointerAt = (drag: Pick<DragMoveEvent, 'activatorEvent' | 'delta'>) =>
    live.current() ?? getCalendarPointerPosition(drag);

  const grabOffset = (
    drag: DragMoveEvent | DragEndEvent,
    data: CalendarDropData | undefined,
    event: T,
    cell: unknown,
  ) => {
    const pressed = resolveCalendarDrop(
      data,
      getCalendarPointerPosition({ ...drag, delta: { x: 0, y: 0 } }),
    );

    if (
      !pressed ||
      String(drag.active.id).startsWith('more:') ||
      typeof cell !== 'string' ||
      isAllDayEvent(event, { timeZone: range.timeZone })
    ) {
      return 0;
    }

    const wall = new TZDate(Date.parse(pressed.start), range.timeZone);
    const minutes = wall.getHours() * 60 + wall.getMinutes() + wall.getSeconds() / 60;

    return wallTimeToInstant(cell, minutes, range.timeZone) - Date.parse(event.start);
  };

  const resolve = (
    drag: DragMoveEvent | DragEndEvent,
    event: T,
    cell: unknown,
  ): CalendarPlacement | null => {
    const data = drag.over?.data.current as CalendarDropData | undefined;
    const next = resolveCalendarDrop(data, pointerAt(drag));
    if (next?.kind !== 'time' || dateOnly) return next;

    if (grab.current === null) grab.current = grabOffset(drag, data, event, cell);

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
    held.current = { cell: active.data.current?.cell, event };
    live.start();
    const rect = active.rect.current.initial ?? active.rect.current.translated;
    setActiveId(id);
    setActiveHeight(rect?.height ?? 0);
  };

  const onDragMove = (drag: DragMoveEvent) => {
    lastMove.current = drag;
    const { cell, event } = heldFor(drag.active) ?? {};
    if (!event || !canEdit(event)) return place(null);
    const next = resolve(drag, event, cell);
    setOverTime(next?.kind === 'time');
    const options = moveOptions(cell);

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

  const onDragOver = ({ over }: DragOverEvent) => {
    if (lastMove.current) onDragMove({ ...lastMove.current, over });
  };

  const refreshMove = () => {
    if (lastMove.current) onDragMove(lastMove.current);
  };

  const resizeBar = async (change: CalendarChange<T>) => {
    if (!canResize || !canEdit(change.event) || Date.parse(change.end) < Date.parse(change.start)) {
      return;
    }

    if (
      sameInstant(change.start, change.event.start) &&
      sameInstant(change.end, change.event.end ?? change.event.start)
    ) {
      return;
    }

    await commit(change, onResize);
  };

  const onDragCancel = reset;
  const onDragEnd = async (drag: DragEndEvent) => {
    const { cell, event } = heldFor(drag.active) ?? {};
    const dropped = placementRef.current ?? (event ? resolve(drag, event, cell) : null);
    const options = moveOptions(cell);
    reset();
    if (
      drag.over &&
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
    const noon = (instant: number) => dateOnlyValue(dayKey(instant, range.timeZone));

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
    activeEvent: activeId === null ? null : (held.current?.event ?? null),
    activeHeight,
    activeId,
    barsResizable: canResize,
    cells,
    events: displayedEvents,
    handlers: {
      create,
      createDay,
      onDragCancel,
      onDragEnd,
      onDragMove,
      onDragOver,
      onDragStart,
      resize,
      resizeBar,
    },
    navigate,
    openDay,
    overTime,
    placement,
    pointerAt,
    preview: place,
    refreshMove,
    range,
    resizable,
    setMode: onSetMode,
  };
}
