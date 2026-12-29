'use client';

import { format } from 'date-fns';
import type { CSSProperties, ReactNode } from 'react';
import { useMemo, useState } from 'react';

import { Skeleton } from '../components/skeleton.js';
import { useNow } from '../hooks/use-now.js';
import { AllDayRow } from './AllDayRow.js';
import { CalendarDnd } from './CalendarDnd.js';
import { DEFAULT_DURATION, DEFAULT_SNAP } from './core/gesture.js';
import {
  type CalendarEvent,
  dayKey,
  getRangeDays,
  toDayItems,
  wallMinutes,
  zoneLabel,
} from './core/index.js';
import { allDayHeight, layoutWeekRow, packRows } from './core/layout/allDay.js';
import { isNearNow, type WorkHours } from './core/layout/scroll.js';
import { formatEventTime, hourCycleFor, plainSpaces } from './core/locale.js';
import { DayColumn } from './DayColumn.js';
import type { CalendarEventLayout } from './EventChip.js';
import { SKELETON_HOURS } from './skeleton.js';
import { useAllDay } from './useAllDay.js';
import { useBarResize } from './useBarResize.js';
import {
  type CalendarCreate,
  hasEnded,
  placementDays,
  useCalendar,
  type UseCalendarProps,
} from './useCalendar.js';
import { useGridEdges } from './useGridEdges.js';
import { useSize } from './useSize.js';
import { useTimeGridScroll } from './useTimeGridScroll.js';

export type TimeGridProps<T extends CalendarEvent> = UseCalendarProps<T> & {
  /** Whether the all-day row shows every row instead of its cap; saved per user by the admin. */
  allDayExpanded?: boolean;
  /** The starting px of one hour (24–160, default 48); hours still grow to fill a tall grid. */
  hourHeight?: number;
  /** Draws skeleton chips in every day while the first events load. */
  loading?: boolean;
  onAllDayExpandedChange?: (expanded: boolean) => void;
  /** Called with the new zoom step count when the user zooms with ⇧⌘. / ⇧⌘, / ⇧⌘0. */
  onZoomChange?: (zoom: number) => void;
  /** Whether a panel or popover is open: a click on empty grid then only closes it. */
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
const DEFAULT_COLUMN_PX = 200;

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
  const dayCount = props.mode === 'day' ? 1 : (props.days ?? 7);
  const days = getRangeDays(calendar.range, dayCount);
  const locale = props.locale ?? 'en-US';
  const displayZone = props.timeZone ?? 'UTC';
  const isAllDay = useAllDay<T>({
    dateOnly: props.dateOnly,
    timeZone: calendar.range.timeZone,
  });

  const timed = calendar.cells.filter(({ event }) => !isAllDay(event));
  const pending = props.pending
    ? { end: Date.parse(props.pending.end), start: Date.parse(props.pending.start) }
    : null;

  const columns = useSize('width', DEFAULT_COLUMN_PX * dayCount);
  const columnPx = columns.size / dayCount;
  const now = useNow();
  const isPast = (event: T) =>
    hasEnded(event, now, { dateOnly: props.dateOnly, timeZone: displayZone });

  const today = now === null ? null : dayKey(now, displayZone);
  const keys = days.map((day) => format(day, 'yyyy-MM-dd'));
  const todayShown = today !== null && keys.includes(today);
  const nowMinute = now === null || !todayShown ? null : wallMinutes(now, displayZone);
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = props.allDayExpanded ?? ownExpanded;
  const setExpanded = (next: boolean) => {
    setOwnExpanded(next);
    props.onAllDayExpandedChange?.(next);
  };

  const allDayEvents = useMemo(
    () =>
      new Map(calendar.events.filter((event) => isAllDay(event)).map((event) => [event.id, event])),
    [calendar.events, isAllDay],
  );

  const allDayItems = useMemo(
    () => toDayItems([...allDayEvents.values()], calendar.range),
    [allDayEvents, calendar.range],
  );

  const allDayRows = useMemo(() => packRows(allDayItems), [allDayItems]);
  const calendarPx = props.width ?? columns.size + TIMES_PX;
  const timesPx = calendarPx < NARROW_GUTTER_PX ? NARROW_TIMES_PX : TIMES_PX;
  const cap = calendarPx < NARROW_CALENDAR_PX ? 3 : 4;
  const allDayLayout = layoutWeekRow(allDayItems, allDayRows, {
    cap: expanded ? Infinity : cap,
    days: dayCount,
    selectedId: props.selectedId,
    weekStart: 0,
  });

  const allDayPx = allDayHeight(allDayLayout.rows, { cap, expanded });
  const openingMinutes = () => {
    const current = Date.now();
    const starts = timed
      .filter(({ startsBeforeCell }) => !startsBeforeCell)
      .map(({ start }) => wallMinutes(Date.parse(start), calendar.range.timeZone));

    return {
      firstEventMinutes: starts.length ? Math.min(...starts) : undefined,
      nowMinutes: keys.includes(dayKey(current, displayZone))
        ? wallMinutes(current, displayZone)
        : null,
    };
  };

  const { allDayRow, hour, onKeyDown, onScroll, scroll, settle } = useTimeGridScroll({
    allDayPx,
    dragging: calendar.activeId !== null,
    fetching: Boolean(props.refreshing || (props.loading && !props.events.length)),
    hourHeight: props.hourHeight,
    onZoomChange: props.onZoomChange,
    opening: `${calendar.range.start}|${props.mode}`,
    openingMinutes,
    workStart: props.workHours?.start,
    zoom: props.zoom,
  });

  const edges = useGridEdges({ area: columns.ref, calendar, scroller: scroll.ref });
  const bars = useBarResize<T>({
    dateOnly: props.dateOnly,
    endDateOnly: props.endDateOnly,
    locale,
    onCommit: calendar.handlers.resizeBar,
    onPreview: calendar.preview,
    timeZone: calendar.range.timeZone,
  });

  return (
    <CalendarDnd
      active={calendar.overTime ? null : calendar.activeEvent}
      handlers={edges.handlers}
      renderEvent={props.renderEvent}
      resizeLabel={bars.label}
    >
      <div
        className={`frog-calendar__time-grid${calendar.overTime ? ' frog-calendar__time-grid--moving' : ''}`}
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
          onScroll={onScroll}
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
    </CalendarDnd>
  );
}
