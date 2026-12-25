'use client';

import { TZDate } from '@date-fns/tz';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { format } from 'date-fns';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

import { Skeleton } from '../components/skeleton.js';
import { AllDayRow } from './AllDayRow.js';
import { DEFAULT_DURATION, DEFAULT_SNAP } from './core/gesture.js';
import { type CalendarEvent, dayKey, getRangeDays, toDayItems, zoneLabel } from './core/index.js';
import { allDayHeight, layoutWeekRow, packRows } from './core/layout/allDay.js';
import {
  hourPx,
  initialScrollTop,
  isNearNow,
  stepZoom,
  type WorkHours,
} from './core/layout/scroll.js';
import { formatEventTime, hourCycleFor, plainSpaces } from './core/locale.js';
import { DayColumn } from './DayColumn.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import { SKELETON_HOURS } from './skeleton.js';
import { BarResizePill, useBarResize } from './useBarResize.js';
import {
  type CalendarCreate,
  hasEnded,
  isAllDayEvent,
  placementDays,
  useCalendar,
  type UseCalendarProps,
} from './useCalendar.js';
import { useGridEdges } from './useGridEdges.js';
import { useNow } from './useNow.js';
import { useSize } from './useSize.js';

export type TimeGridProps<T extends CalendarEvent> = UseCalendarProps<T> & {
  /** Whether the all-day row shows every row instead of its cap; saved per user by the admin. */
  allDayExpanded?: boolean;
  /** The starting px of one hour (24–160, default 48); hours still grow to fill a tall grid. */
  hourHeight?: number;
  isAllDay?: (event: T) => boolean;
  /** Draws skeleton chips in every day while the first events load. */
  loading?: boolean;
  onAllDayExpandedChange?: (expanded: boolean) => void;
  /** Called with the new zoom step count when the user zooms with ⇧⌘. / ⇧⌘, / ⇧⌘0. */
  onZoomChange?: (zoom: number) => void;
  /** Whether a panel or popover is open: a click on empty grid then only closes it (§7 test 6). */
  overlayOpen?: boolean;
  /** The range being created while its panel is open, drawn as a dashed chip until it closes. */
  pending?: CalendarCreate | null;
  /** The dashed chip's title, such as "New task"; default "New event". */
  pendingLabel?: string;
  /** Week and day pass the chip's layout; month and the all-day row pass none. */
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  /**
   * Marks the calendar busy while events load. The grid opens again once, when a range's first
   * events show, unless the person has scrolled or pressed it by then.
   */
  refreshing?: boolean;
  /** The open record: drawn above the others and never folded into a "+N". */
  selectedId?: string | null;
  /** Working hours in the display zone: shades the rest and sets where the grid opens. */
  workHours?: WorkHours;
  /** The calendar's own width in px; it picks the hour column's width and the all-day cap. */
  width?: number;
  /** The user's zoom, in 8 px steps from `hourHeight`. */
  zoom?: number;
};

const TIMES_PX = 64;
const NARROW_TIMES_PX = 44;
const NARROW_CALENDAR_PX = 600;
const NARROW_GUTTER_PX = 480;
const NARROW_DAY_NAME_PX = 72;

/**
 * The grid's drag sensors: a mouse drag starts after 5 px; a finger must rest on a chip for
 * 400 ms (6 px slack) to lift it, so a swipe scrolls the grid instead (121 rule 5).
 */
export const CALENDAR_SENSORS = {
  mouse: { activationConstraint: { distance: 5 } },
  touch: { activationConstraint: { delay: 400, tolerance: 6 } },
} as const;
const DEFAULT_COLUMN_PX = 200;
const MAX_SCROLL_TRIES = 30;

function minutesIn(instant: number, timeZone: string) {
  const zoned = new TZDate(instant, timeZone);

  return zoned.getHours() * 60 + zoned.getMinutes();
}

function hourLabel(hour: number, locale: string) {
  return hourCycleFor(locale) === 'h12'
    ? plainSpaces(
        new Intl.DateTimeFormat(locale, {
          hour: 'numeric',
          hourCycle: 'h12',
          timeZone: 'UTC',
        }).format(Date.UTC(2000, 0, 1, hour)),
      )
    : String(hour).padStart(2, '0');
}

export function TimeGrid<T extends CalendarEvent>(props: TimeGridProps<T>) {
  const calendar = useCalendar(props);
  const sensors = useSensors(
    useSensor(MouseSensor, CALENDAR_SENSORS.mouse),
    useSensor(TouchSensor, CALENDAR_SENSORS.touch),
  );

  const dayCount = props.mode === 'day' ? 1 : (props.days ?? 7);
  const days = getRangeDays(calendar.range, dayCount);
  const locale = props.locale ?? 'en-US';
  const displayZone = props.timeZone ?? 'UTC';
  const isAllDay =
    props.isAllDay ??
    ((event: T) =>
      isAllDayEvent(event, { dateOnly: props.dateOnly, timeZone: calendar.range.timeZone }));

  const timed = calendar.cells.filter(({ event }) => !isAllDay(event));
  const pending = props.pending
    ? { end: Date.parse(props.pending.end), start: Date.parse(props.pending.start) }
    : null;

  const active = calendar.activeEvent;
  const columns = useSize('width', DEFAULT_COLUMN_PX * dayCount);
  const columnPx = columns.size / dayCount;
  const scroll = useSize('height', 0);
  const edges = useGridEdges({ area: columns.ref, calendar, scroller: scroll.ref });
  const bars = useBarResize<T>({
    dateOnly: props.dateOnly,
    endDateOnly: props.endDateOnly,
    locale,
    onCommit: calendar.handlers.resizeBar,
    onPreview: calendar.preview,
    timeZone: calendar.range.timeZone,
  });

  const [ownZoom, setOwnZoom] = useState(0);
  const zoom = props.zoom ?? ownZoom;
  const hour = hourPx({ availableHeight: scroll.size, hourHeight: props.hourHeight, zoom });
  const now = useNow();
  const isPast = (event: T) =>
    hasEnded(event, now, { dateOnly: props.dateOnly, timeZone: displayZone });

  const today = now === null ? null : dayKey(now, displayZone);
  const keys = days.map((day) => format(day, 'yyyy-MM-dd'));
  const todayShown = today !== null && keys.includes(today);
  const nowMinute = now === null || !todayShown ? null : minutesIn(now, displayZone);
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = props.allDayExpanded ?? ownExpanded;
  const setExpanded = (next: boolean) => {
    setOwnExpanded(next);
    props.onAllDayExpandedChange?.(next);
  };

  const allDayEvents = new Map(
    calendar.events.filter((event) => isAllDay(event)).map((event) => [event.id, event]),
  );

  const allDayItems = toDayItems([...allDayEvents.values()], calendar.range);
  const calendarPx = props.width ?? columns.size + TIMES_PX;
  const timesPx = calendarPx < NARROW_GUTTER_PX ? NARROW_TIMES_PX : TIMES_PX;
  const cap = calendarPx < NARROW_CALENDAR_PX ? 3 : 4;
  const allDayLayout = layoutWeekRow(allDayItems, packRows(allDayItems), {
    cap: expanded ? Infinity : cap,
    days: dayCount,
    selectedId: props.selectedId,
    weekStart: 0,
  });

  const allDayPx = allDayHeight(allDayLayout.rows, { cap, expanded });
  const topMinute = useRef<number | null>(null);
  const shownHour = useRef(hour);
  const opening = `${calendar.range.start}|${props.mode}`;
  const fetching = Boolean(props.refreshing || (props.loading && !props.events.length));
  const firstLoad = useRef<{ key: string; settled: boolean } | null>(null);
  const ownTop = useRef(0);
  const allDayRow = useRef<HTMLDivElement>(null);
  const drawnAllDayPx = useRef<number | null>(null);

  const scrollTo = (node: HTMLElement, top: number) => {
    node.scrollTop = top;
    ownTop.current = node.scrollTop;
  };

  const settle = () => {
    firstLoad.current = { key: opening, settled: true };
  };

  useLayoutEffect(() => {
    const drawn = allDayRow.current?.getBoundingClientRect().height ?? 0;
    const change = drawnAllDayPx.current === null ? 0 : drawn - drawnAllDayPx.current;
    const node = scroll.ref.current;

    drawnAllDayPx.current = drawn;

    if (change && node && calendar.activeId === null) scrollTo(node, node.scrollTop + change);
  }, [allDayPx, calendar.activeId, scroll.ref]);

  const openScroll = () => {
    if (calendar.activeId !== null) return;
    let tries = 0;
    let frame = 0;

    const open = () => {
      const node = scroll.ref.current;

      if (!node) return;

      if (node.clientHeight === 0 && tries++ < MAX_SCROLL_TRIES) {
        frame = requestAnimationFrame(open);

        return;
      }

      const current = Date.now();
      const zoneToday = dayKey(current, displayZone);
      const starts = timed
        .filter(({ startsBeforeCell }) => !startsBeforeCell)
        .map(({ start }) => minutesIn(Date.parse(start), calendar.range.timeZone));

      const px = hourPx({
        availableHeight: node.clientHeight,
        hourHeight: props.hourHeight,
        zoom,
      });

      const target = initialScrollTop({
        firstEventMinutes: starts.length ? Math.min(...starts) : undefined,
        hourPx: px,
        nowMinutes: keys.includes(zoneToday) ? minutesIn(current, displayZone) : null,
        visibleHeight: node.clientHeight,
        workStart: props.workHours?.start,
      });

      scrollTo(node, target);
      topMinute.current = (target / px) * 60;
    };

    open();

    return () => cancelAnimationFrame(frame);
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps -- reopens only when the date or mode changes, never after a save or a drag
  useLayoutEffect(openScroll, [opening]);

  useLayoutEffect(() => {
    const seen = firstLoad.current?.key === opening ? firstLoad.current : null;

    if (seen?.settled) return;

    if (fetching) {
      firstLoad.current = { key: opening, settled: false };

      return;
    }

    if (!seen) return;

    settle();

    return openScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reopens once, when a range's first load ends
  }, [fetching, opening]);

  useLayoutEffect(() => {
    const node = scroll.ref.current;

    if (node && topMinute.current !== null && shownHour.current !== hour) {
      scrollTo(node, (topMinute.current / 60) * hour);
    }

    shownHour.current = hour;
  }, [hour, scroll.ref]);

  const zoomBy = (direction: -1 | 0 | 1) => {
    const next = stepZoom(zoom, direction, {
      availableHeight: scroll.size,
      hourHeight: props.hourHeight,
    });

    if (next === zoom) return;

    setOwnZoom(next);
    props.onZoomChange?.(next);
  };

  const onKeyDown = (keyboard: KeyboardEvent) => {
    if (!keyboard.shiftKey || !(keyboard.metaKey || keyboard.ctrlKey)) return;

    const direction = { Comma: -1, Digit0: 0, Period: 1 }[keyboard.code] as -1 | 0 | 1 | undefined;

    if (direction === undefined) return;

    keyboard.preventDefault();
    zoomBy(direction);
  };

  return (
    <DndContext
      autoScroll={false}
      collisionDetection={(args) =>
        pointerWithin(args).length ? pointerWithin(args) : rectIntersection(args)
      }
      sensors={sensors}
      {...edges.handlers}
    >
      <div
        className={[
          'frog-calendar__time-grid',
          dayCount === 1 && 'frog-calendar__time-grid--day',
          calendar.overTime && 'frog-calendar__time-grid--moving',
        ]
          .filter(Boolean)
          .join(' ')}
        onKeyDown={onKeyDown}
        style={
          {
            '--frog-calendar-days': dayCount,
            '--frog-calendar-gutter': `${timesPx}px`,
            '--frog-calendar-hour': `${hour}px`,
          } as CSSProperties
        }
      >
        <div className="frog-calendar__days-header">
          <span
            className="frog-calendar__zone"
            title={zoneLabel(keys, displayZone, { locale, style: 'long' })}
          >
            {zoneLabel(keys, displayZone, { locale })}
          </span>
          {days.map((day, index) => {
            const key = keys[index];
            const isToday = key === today;

            return (
              <button
                aria-current={isToday ? 'date' : undefined}
                aria-label={new Intl.DateTimeFormat(locale, {
                  day: 'numeric',
                  month: 'long',
                  timeZone: calendar.range.timeZone,
                  weekday: 'long',
                }).format(day)}
                className={[
                  'frog-calendar__day-name fb-slide-none',
                  today !== null && key < today && 'frog-calendar__day-name--past',
                ]
                  .filter(Boolean)
                  .join(' ')}
                key={key}
                onClick={() => calendar.openDay(key)}
                type="button"
              >
                {new Intl.DateTimeFormat(locale, {
                  timeZone: calendar.range.timeZone,
                  weekday: columnPx < NARROW_DAY_NAME_PX ? 'narrow' : 'short',
                }).format(day)}{' '}
                <span className="frog-calendar__day-number">{day.getDate()}</span>
              </button>
            );
          })}
        </div>
        <AllDayRow
          onCreate={props.onCreate ? (day) => void calendar.handlers.createDay(day) : undefined}
          overlayOpen={props.overlayOpen}
          activeId={calendar.activeId}
          canEdit={props.canEdit ?? (() => true)}
          days={days}
          events={allDayEvents}
          expanded={expanded && allDayLayout.rows > cap}
          height={allDayPx}
          isPast={isPast}
          layout={allDayLayout}
          onExpandedChange={setExpanded}
          onResizeStart={calendar.barsResizable ? bars.begin : undefined}
          placing={
            calendar.placement?.kind === 'day'
              ? placementDays(calendar.placement, calendar.range)
              : new Set()
          }
          renderEvent={props.renderEvent}
          rowRef={allDayRow}
          selectedId={props.selectedId}
        />
        <div
          className="frog-calendar__time-scroll"
          onPointerDownCapture={settle}
          onScroll={({ currentTarget: { scrollTop } }) => {
            topMinute.current = (scrollTop / hour) * 60;
            if (Math.abs(scrollTop - ownTop.current) > 1) settle();
          }}
          ref={scroll.ref}
          tabIndex={-1}
        >
          <div className="frog-calendar__times">
            {Array.from({ length: 23 }, (_, index) => index + 1).map((label) => (
              <span
                data-near-now={isNearNow(label, nowMinute) || undefined}
                key={label}
                style={{ top: label * hour }}
              >
                {hourLabel(label, locale)}
              </span>
            ))}
            {nowMinute !== null && now !== null ? (
              <time className="frog-calendar__now-label" style={{ top: (nowMinute / 60) * hour }}>
                {formatEventTime(now, undefined, { locale, timeZone: displayZone })}
              </time>
            ) : null}
          </div>
          <div
            className="frog-calendar__day-columns"
            ref={columns.ref}
            style={{ gridTemplateColumns: `repeat(${dayCount}, minmax(0, 1fr))` }}
          >
            {days.map((day, index) => {
              const key = keys[index];

              return (
                <DayColumn
                  activeId={calendar.activeId}
                  autoScroll={edges.autoScroll}
                  canCreate={Boolean(props.onCreate)}
                  canEdit={props.canEdit ?? (() => true)}
                  columnPx={columnPx}
                  create={calendar.handlers.create}
                  date={day}
                  defaultDuration={props.defaultDuration ?? DEFAULT_DURATION}
                  hourHeight={hour}
                  isPast={isPast}
                  key={key}
                  locale={locale}
                  now={now}
                  nowTimeZone={displayZone}
                  overlayOpen={props.overlayOpen ?? false}
                  pending={pending}
                  pendingLabel={props.pendingLabel ?? 'New event'}
                  placement={calendar.placement}
                  renderEvent={props.renderEvent}
                  resizable={calendar.resizable}
                  resize={calendar.handlers.resize}
                  segments={timed.filter((cell) => cell.cell === key)}
                  selectedId={props.selectedId}
                  snap={props.snap ?? DEFAULT_SNAP}
                  timeZone={calendar.range.timeZone}
                  todayShown={todayShown}
                  workHours={props.workHours}
                />
              );
            })}
          </div>
          {props.loading ? (
            <div
              aria-hidden
              className="frog-calendar__skeleton"
              style={{ gridTemplateColumns: `repeat(${dayCount}, minmax(0, 1fr))` }}
            >
              {days.map((day, index) => (
                <div className="frog-calendar__skeleton-day" key={day.toISOString()}>
                  {SKELETON_HOURS.filter((_, slot) => (slot + index) % 2 === 0).map((at) => (
                    <Skeleton
                      className="frog-calendar__skeleton-chip"
                      key={at}
                      style={{ height: hour, top: at * hour }}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <DragOverlay>
        {active && !calendar.overTime ? (
          <div className="frog-calendar__overlay">
            <EventChip
              disabled
              dragId={`overlay:${active.id}`}
              event={active}
              renderEvent={props.renderEvent}
            />
          </div>
        ) : null}
      </DragOverlay>
      <BarResizePill label={bars.label} />
    </DndContext>
  );
}
