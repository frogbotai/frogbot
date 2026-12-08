'use client';

import { TZDate } from '@date-fns/tz';
import { useDroppable } from '@dnd-kit/core';
import { addDays, addMinutes, differenceInCalendarDays, format, set, startOfDay } from 'date-fns';
import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { useRef, useState } from 'react';

import { CalendarMore } from './CalendarMore.js';
import type { CalendarCellEvent, CalendarEvent } from './core/index.js';
import { chipMetrics } from './core/layout/chipMetrics.js';
import type { WorkHours } from './core/layout/scroll.js';
import { layoutTimed, type TimedBox } from './core/layout/timed.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import {
  type CalendarChange,
  type CalendarPlacement,
  type CalendarResizeEdge,
  resizeCalendarEvent,
} from './useCalendar.js';

const MINUTES_PER_DAY = 1_440;
const NARROW_CHIP_PX = 90;
const SELECTED_LAYER = 40;
const LINE: CalendarEventLayout = { variant: 'line' };

/** The free strip at the right of a day column, in px: 12, or 10 under 80 px wide. */
export function createGapFor(columnPx: number): number {
  return columnPx < 80 ? 10 : 12;
}

type Placed = { box: TimedBox; top: number };

function clearHeight(box: TimedBox, top: number, height: number, others: Placed[]) {
  return others.reduce((clear, other) => {
    const above = other.box.layer > box.layer;
    const across =
      other.box.left < box.left + box.width - 0.001 &&
      other.box.left + other.box.width > box.left + 0.001;

    return above && across && other.top >= top && other.top < top + clear ? other.top - top : clear;
  }, height);
}

export function DayColumn<T extends CalendarEvent>({
  activeId,
  canCreate,
  canEdit,
  columnPx,
  create,
  date,
  hourHeight,
  isPast,
  now,
  nowTimeZone,
  placement,
  renderEvent,
  resizable,
  resize,
  segments,
  selectedId,
  snap,
  timeZone,
  todayShown,
  workHours,
}: {
  activeId: string | null;
  canCreate: boolean;
  canEdit: (event: T) => boolean;
  /** The column's measured width in px, borders included. */
  columnPx: number;
  create: (start: string, end: string) => void;
  date: Date;
  hourHeight: number;
  /** Whether the event is over: its chip is dimmed. */
  isPast: (event: T) => boolean;
  /** The current time in ms, for the now line; `null` before the first tick. */
  now: number | null;
  /** The display zone, which says which day is today even when the grid floats on UTC days. */
  nowTimeZone: string;
  placement: CalendarPlacement | null;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  resizable: boolean;
  resize: (event: T, edge: CalendarResizeEdge, instant: string) => void;
  segments: CalendarCellEvent<T>[];
  selectedId?: string | null;
  snap: number;
  timeZone: string;
  /** Whether today is one of the visible days: other days then draw a faint now line. */
  todayShown: boolean;
  workHours?: WorkHours;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<CalendarChange<T> | null>(null);
  const [hoverTop, setHoverTop] = useState<number | null>(null);
  const gap = createGapFor(columnPx);
  const usablePx = Math.max(1, columnPx - 1 - gap);
  const dayStart = startOfDay(new TZDate(date.getTime(), timeZone));
  const dayEnd = addDays(dayStart, 1);
  const key = format(dayStart, 'yyyy-MM-dd');
  const zonedNow = now === null ? null : new TZDate(now, nowTimeZone);
  const isToday = zonedNow !== null && format(zonedNow, 'yyyy-MM-dd') === key;
  const nowMinute = zonedNow === null ? null : zonedNow.getHours() * 60 + zonedNow.getMinutes();
  const minuteOf = (instant: number) => {
    const zoned = new TZDate(instant, timeZone);
    if (differenceInCalendarDays(zoned, dayStart) > 0) return MINUTES_PER_DAY;

    return Math.max(0, zoned.getHours() * 60 + zoned.getMinutes());
  };

  const minutesOf = (start: number, end: number) => {
    const from = Math.max(start, dayStart.getTime());
    const to = Math.min(end, dayEnd.getTime());
    const top = minuteOf(from);
    const wallBottom = minuteOf(to);
    const bottom =
      wallBottom > top ? wallBottom : Math.min(MINUTES_PER_DAY, top + (to - from) / 60_000);

    return { bottom, top };
  };

  const box = (start: number, end: number) => {
    const { bottom, top } = minutesOf(start, end);

    return {
      height: Math.max(18, ((bottom - top) / 60) * hourHeight),
      top: (top / 60) * hourHeight,
    };
  };

  const across = ({ left, width }: { left: number; width: number }): CSSProperties => ({
    left: `calc(${left} * (100% - var(--frog-calendar-create-gap)))`,
    width: `calc(${width} * (100% - var(--frog-calendar-create-gap)))`,
  });

  const instantAt = (clientY: number) => {
    const rect = ref.current?.getBoundingClientRect();
    const ratio = rect?.height ? (clientY - rect.top) / rect.height : 0;
    const minutes = Math.max(0, Math.min(MINUTES_PER_DAY, ratio * MINUTES_PER_DAY));
    const snapped = Math.round(minutes / snap) * snap;
    const instant =
      snapped >= MINUTES_PER_DAY
        ? dayEnd
        : set(dayStart, { hours: Math.floor(snapped / 60), minutes: snapped % 60 });

    return new Date(instant.getTime()).toISOString();
  };

  const drop = useDroppable({
    data: {
      slotAt: (_clientX: number, clientY: number): CalendarPlacement => {
        const start = instantAt(clientY);

        return { end: addMinutes(start, snap).toISOString(), key, kind: 'time', start };
      },
    },
    id: `time-${key}`,
  });

  const setRef = (node: HTMLDivElement | null) => {
    ref.current = node;
    drop.setNodeRef(node);
  };

  const beginCreate = (pointer: PointerEvent) => {
    const target = pointer.target as HTMLElement;

    if (
      pointer.button !== 0 ||
      !pointer.currentTarget.contains(target) ||
      target.closest('.frog-calendar__event, .frog-calendar__more-chip')
    ) {
      return;
    }

    const column = pointer.currentTarget;
    const pointerId = pointer.pointerId;
    column.setPointerCapture(pointerId);
    const start = instantAt(pointer.clientY);
    const finish = (event: globalThis.PointerEvent) => {
      column.releasePointerCapture(pointerId);
      create(start, instantAt(event.clientY));
      window.removeEventListener('pointerup', finish);
    };

    window.addEventListener('pointerup', finish);
  };

  const beginResize = (event: T, edge: CalendarResizeEdge) => {
    const at = (clientY: number) =>
      resizeCalendarEvent({ edge, event, instant: instantAt(clientY), snap, timeZone });

    const stop = () => {
      setPreview(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', cancel);
    };

    const move = (moved: globalThis.PointerEvent) => setPreview(at(moved.clientY));
    const finish = (released: globalThis.PointerEvent) => {
      stop();
      resize(event, edge, instantAt(released.clientY));
    };

    const cancel = (keyboard: KeyboardEvent) => {
      if (keyboard.key === 'Escape') stop();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', cancel);
  };

  const shown = segments.map((segment) =>
    preview?.event.id === segment.event.id
      ? {
          ...segment,
          end: new Date(Math.min(Date.parse(preview.end), dayEnd.getTime())).toISOString(),
          start: new Date(Math.max(Date.parse(preview.start), dayStart.getTime())).toISOString(),
        }
      : segment,
  );

  const items = shown.map(({ end, event, start }) => {
    const { bottom, top } = minutesOf(Date.parse(start), Date.parse(end));

    return { end: bottom, id: event.id, start: top };
  });

  const layout = layoutTimed(items, {
    columnPx: usablePx,
    hourPx: hourHeight,
    pinned: [preview?.event.id, selectedId].filter((id): id is string => Boolean(id)),
  });

  const placed = items.flatMap(({ id, start }) => {
    const found = layout.boxes.get(id);

    return found ? [{ box: found, top: (start / 60) * hourHeight }] : [];
  });

  const hover = (pointer: PointerEvent) => {
    const rect = ref.current?.getBoundingClientRect();

    if (!rect?.height) return;

    const snapped =
      Math.round((((pointer.clientY - rect.top) / rect.height) * MINUTES_PER_DAY) / snap) * snap;

    setHoverTop((Math.min(snapped, MINUTES_PER_DAY) / 60) * hourHeight);
  };

  return (
    <div
      className={`frog-calendar__day-column${canCreate ? ' frog-calendar__day-column--creatable' : ''}`}
      onPointerDown={beginCreate}
      ref={setRef}
      style={{ '--frog-calendar-create-gap': `${gap}px` } as CSSProperties}
    >
      {Array.from({ length: 24 }, (_, hour) => (
        <div className="frog-calendar__slot" key={hour} />
      ))}
      {workHours
        ? [
            [0, workHours.start],
            [workHours.end, 24],
          ]
            .filter(([from, to]) => to > from)
            .map(([from, to]) => (
              <div
                aria-hidden
                className="frog-calendar__offhours"
                key={from}
                style={{ height: (to - from) * hourHeight, top: from * hourHeight }}
              />
            ))
        : null}
      {nowMinute !== null && (isToday || todayShown) ? (
        <div
          aria-hidden
          className={`frog-calendar__now${isToday ? '' : ' frog-calendar__now--faint'}`}
          style={{ top: (nowMinute / 60) * hourHeight }}
        >
          {isToday ? <span /> : null}
        </div>
      ) : null}
      <div
        aria-hidden
        className="frog-calendar__create-strip"
        onPointerLeave={() => setHoverTop(null)}
        onPointerMove={canCreate ? hover : undefined}
      >
        {canCreate && hoverTop !== null ? (
          <span className="frog-calendar__create-line" style={{ top: hoverTop }} />
        ) : null}
      </div>
      {shown.map(({ end, endsAfterCell, event, start, startsBeforeCell }) => {
        const found = layout.boxes.get(event.id);

        if (!found) return null;

        const edges: CalendarResizeEdge[] = [
          ...(startsBeforeCell ? [] : (['start'] as const)),
          ...(endsAfterCell ? [] : (['end'] as const)),
        ];

        const { bottom, top } = minutesOf(Date.parse(start), Date.parse(end));
        const topPx = (top / 60) * hourHeight;
        const heightPx = ((bottom - top) / 60) * hourHeight;
        const widthPx = found.width * usablePx;
        const metrics = chipMetrics(clearHeight(found, topPx, heightPx, placed), { widthPx });
        const selected = selectedId === event.id;

        return (
          <EventChip
            cell={key}
            disabled={!canEdit(event)}
            dragId={`${event.id}:${key}`}
            event={event}
            hidden={activeId === event.id}
            key={event.id}
            layout={{
              density: metrics.compact ? 'compact' : 'regular',
              endsAfter: endsAfterCell,
              fieldRows: metrics.fieldRows,
              lines: metrics.lines,
              narrow: widthPx < NARROW_CHIP_PX,
              startsBefore: startsBeforeCell,
              variant: 'grid',
            }}
            past={isPast(event)}
            onResizeStart={resizable ? (edge) => beginResize(event, edge) : undefined}
            renderEvent={renderEvent}
            resizeEdges={edges}
            style={{
              ...box(Date.parse(start), Date.parse(end)),
              ...across(found),
              zIndex: selected ? SELECTED_LAYER : 2 + found.layer,
            }}
          />
        );
      })}
      {layout.more.map((run) => (
        <CalendarMore
          canEdit={canEdit}
          cell={key}
          cells={shown
            .filter(({ event }) => run.ids.includes(event.id))
            .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))}
          variant="chip"
          heading={format(dayStart, 'EEE d')}
          key={run.ids.join(',')}
          label={`${run.ids.length} more`}
          layout={LINE}
          renderEvent={renderEvent}
          style={{
            ...across(run),
            height: Math.max(18, ((run.end - run.start) / 60) * hourHeight),
            top: (run.start / 60) * hourHeight,
          }}
        >
          +{run.ids.length}
        </CalendarMore>
      ))}
      {placement?.key === key && placement.kind === 'time' ? (
        <div
          className="frog-calendar__preview"
          style={box(Date.parse(placement.start), Date.parse(placement.end))}
        />
      ) : null}
    </div>
  );
}
