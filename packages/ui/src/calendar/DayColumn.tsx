'use client';

import { TZDate } from '@date-fns/tz';
import { useDroppable } from '@dnd-kit/core';
import { addDays, format, startOfDay } from 'date-fns';
import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { useRef, useState } from 'react';

import { CalendarMore } from './CalendarMore.js';
import { formatDuration } from './core/gesture.js';
import {
  type CalendarCellEvent,
  type CalendarEvent,
  segmentMinutes,
  wallTimeToInstant,
} from './core/index.js';
import { chipMetrics } from './core/layout/chipMetrics.js';
import type { WorkHours } from './core/layout/scroll.js';
import { layoutTimed, type TimedBox } from './core/layout/timed.js';
import { formatEventTime } from './core/locale.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import type { CalendarPlacement, CalendarResizeEdge } from './useCalendar.js';
import {
  type CalendarDraft,
  type ColumnAutoScroll,
  useColumnGestures,
} from './useColumnGestures.js';

const MINUTES_PER_DAY = 1_440;
const NARROW_CHIP_PX = 90;
const SELECTED_LAYER = 40;
const LINE: CalendarEventLayout = { variant: 'line' };
const DURATION_LINE_PX = 36;
const DRAFT_ID = '__draft';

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
  autoScroll,
  canCreate,
  canEdit,
  columnPx,
  create,
  date,
  defaultDuration,
  hourHeight,
  isPast,
  locale,
  now,
  nowTimeZone,
  overlayOpen,
  pending,
  pendingLabel,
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
  /** Scrolls the grid while a create or resize rests near its top or bottom edge (115). */
  autoScroll?: ColumnAutoScroll;
  canCreate: boolean;
  canEdit: (event: T) => boolean;
  /** The column's measured width in px, borders included. */
  columnPx: number;
  /** Creates a record over a range, already snapped. */
  create: (range: CalendarDraft) => void;
  date: Date;
  /** Minutes a click creates (113). */
  defaultDuration: number;
  hourHeight: number;
  /** Whether the event is over: its chip is dimmed. */
  isPast: (event: T) => boolean;
  locale: string;
  /** The current time in ms, for the now line; `null` before the first tick. */
  now: number | null;
  /** The display zone, which says which day is today even when the grid floats on UTC days. */
  nowTimeZone: string;
  /** Whether a panel or popover is open: a click on empty grid then only closes it (§7 test 6). */
  overlayOpen: boolean;
  /** The range being created while its panel is open, drawn as a dashed chip. */
  pending: CalendarDraft | null;
  /** The dashed chip's title, such as "New task". */
  pendingLabel: string;
  placement: CalendarPlacement | null;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  resizable: boolean;
  resize: (event: T, edge: CalendarResizeEdge, instant: string, snap: number) => void;
  segments: CalendarCellEvent<T>[];
  selectedId?: string | null;
  snap: number;
  timeZone: string;
  /** Whether today is one of the visible days: other days then draw a faint now line. */
  todayShown: boolean;
  workHours?: WorkHours;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hoverTop, setHoverTop] = useState<number | null>(null);
  const gap = createGapFor(columnPx);
  const usablePx = Math.max(1, columnPx - 1 - gap);
  const dayStart = startOfDay(new TZDate(date.getTime(), timeZone));
  const dayEnd = addDays(dayStart, 1);
  const key = format(dayStart, 'yyyy-MM-dd');
  const zonedNow = now === null ? null : new TZDate(now, nowTimeZone);
  const isToday = zonedNow !== null && format(zonedNow, 'yyyy-MM-dd') === key;
  const nowMinute = zonedNow === null ? null : zonedNow.getHours() * 60 + zonedNow.getMinutes();
  const minutesOf = (start: number, end: number) => segmentMinutes(start, end, key, timeZone);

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

    return wallTimeToInstant(key, minutes, timeZone);
  };

  const drop = useDroppable({
    data: {
      slotAt: (_clientX: number, clientY: number): CalendarPlacement => {
        const start = instantAt(clientY);

        return {
          end: new Date(start + snap * 60_000).toISOString(),
          key,
          kind: 'time',
          start: new Date(start).toISOString(),
        };
      },
    },
    id: `time-${key}`,
  });

  const setRef = (node: HTMLDivElement | null) => {
    ref.current = node;
    drop.setNodeRef(node);
  };

  const { beginCreate, beginResize, draft, edge, preview } = useColumnGestures<T>({
    autoScroll,
    canCreate,
    create,
    day: key,
    defaultDuration,
    instantAt,
    overlayOpen,
    resize,
    snap,
    timeZone,
  });

  const shown = segments.map((segment) =>
    preview?.event.id === segment.event.id
      ? {
          ...segment,
          end: new Date(Math.min(Date.parse(preview.end), dayEnd.getTime())).toISOString(),
          event: { ...segment.event, end: preview.end, start: preview.start },
          start: new Date(Math.max(Date.parse(preview.start), dayStart.getTime())).toISOString(),
        }
      : segment,
  );

  const moving =
    placement?.key === key && placement.kind === 'time'
      ? { end: Date.parse(placement.end), start: Date.parse(placement.start) }
      : null;

  const pendingHere =
    pending && pending.start < dayEnd.getTime() && pending.end > dayStart.getTime()
      ? pending
      : null;

  const ghost = draft ?? moving ?? pendingHere;

  const items = shown.map(({ end, event, start }) => {
    const { bottom, top } = minutesOf(Date.parse(start), Date.parse(end));

    return { end: bottom, id: event.id, start: top };
  });

  const ghostItem = ghost
    ? (() => {
        const { bottom, top } = minutesOf(ghost.start, ghost.end);

        return { end: bottom, id: DRAFT_ID, start: top };
      })()
    : null;

  const layout = layoutTimed(ghostItem ? [...items, ghostItem] : items, {
    columnPx: usablePx,
    hourPx: hourHeight,
    pinned: [ghostItem?.id, preview?.event.id, selectedId].filter((id): id is string =>
      Boolean(id),
    ),
  });

  const ghostBox = ghostItem ? layout.boxes.get(DRAFT_ID) : undefined;
  const range = (start: number, end: number) => formatEventTime(start, end, { locale, timeZone });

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
      data-calendar-time-day={key}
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
            onResizeStart={resizable ? (edge, press) => beginResize(event, edge, press) : undefined}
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
      {ghost && ghostBox ? (
        <div
          aria-hidden={pendingHere === ghost ? undefined : true}
          className={[
            'frog-calendar__draft',
            ghost === moving && 'frog-calendar__draft--move',
            ghost === pendingHere && 'frog-calendar__draft--pending',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ ...box(ghost.start, ghost.end), ...across(ghostBox) }}
        >
          {ghost === pendingHere ? (
            <strong className="frog-calendar__draft-title">{pendingLabel}</strong>
          ) : null}
          <span className="frog-calendar__draft-time">{range(ghost.start, ghost.end)}</span>
          {ghost !== pendingHere &&
          ((ghost.end - ghost.start) / 3_600_000) * hourHeight >= DURATION_LINE_PX ? (
            <span className="frog-calendar__draft-duration">
              {formatDuration(ghost.end - ghost.start)}
            </span>
          ) : null}
        </div>
      ) : null}
      {preview && edge ? (
        <span
          aria-hidden
          className={`frog-calendar__edge-time frog-calendar__edge-time--${edge}`}
          style={{
            top:
              box(Date.parse(preview.start), Date.parse(preview.end)).top +
              (edge === 'end' ? box(Date.parse(preview.start), Date.parse(preview.end)).height : 0),
          }}
        >
          {formatEventTime(Date.parse(edge === 'start' ? preview.start : preview.end), undefined, {
            locale,
            timeZone,
          })}
        </span>
      ) : null}
    </div>
  );
}
