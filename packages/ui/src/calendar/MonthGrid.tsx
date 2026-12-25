'use client';

import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { addDays, format } from 'date-fns';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

import { Skeleton } from '../components/skeleton.js';
import { useNow } from '../hooks/use-now.js';
import { CalendarBars, columnLeft, columnWidth } from './CalendarBars.js';
import { CalendarMore } from './CalendarMore.js';
import { CompactMonth } from './CompactMonth.js';
import {
  type CalendarCellEvent,
  type CalendarEvent,
  dayKey,
  getRangeDays,
  parseCalendarDate,
  toDayItems,
} from './core/index.js';
import { DAY_BAR_HEIGHT, DAY_ROW_PITCH, layoutWeekRow, packRows } from './core/layout/allDay.js';
import { MONTH_SLOT_METRICS, monthSlots } from './core/layout/month.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import { SKELETON_MONTH_BARS } from './skeleton.js';
import { CALENDAR_SENSORS } from './TimeGrid.js';
import { BarResizePill, useBarResize } from './useBarResize.js';
import {
  type CalendarPlacement,
  hasEnded,
  isAllDayEvent,
  placementDays,
  useCalendar,
  type UseCalendarProps,
} from './useCalendar.js';
import { useCellCreate } from './useGesture.js';
import { useGridEdges } from './useGridEdges.js';

const DEFAULT_ROW_PX = 96;
const BAR: CalendarEventLayout = { variant: 'bar' };
const LINE: CalendarEventLayout = { variant: 'line' };

function dayLabel(date: Date, locale: string, timeZone: string) {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    timeZone,
    weekday: 'long',
  }).format(date);
}

function MonthCell({
  date,
  inMonth,
  loading,
  locale,
  onCreate,
  onOpenDay,
  overlayOpen,
  placing,
  timeZone,
  today,
}: {
  date: Date;
  inMonth: boolean;
  loading?: boolean;
  locale: string;
  onCreate?: () => void;
  onOpenDay: () => void;
  overlayOpen: boolean;
  placing: boolean;
  timeZone: string;
  today: boolean;
}) {
  const key = format(date, 'yyyy-MM-dd');
  const weekend = date.getDay() === 0 || date.getDay() === 6;
  const drop = useDroppable({
    data: {
      slotAt: (): CalendarPlacement => ({
        end: addDays(date, 1).toISOString(),
        key,
        kind: 'day',
        start: date.toISOString(),
      }),
    },
    id: `month-${key}`,
  });

  const create = useCellCreate(overlayOpen, onCreate);

  return (
    <div
      className={[
        'frog-calendar__month-cell',
        !inMonth && 'frog-calendar__month-outside',
        weekend && 'frog-calendar__month-weekend',
        placing && 'frog-calendar__month-cell--placing',
        onCreate && 'frog-calendar__month-cell--creatable',
      ]
        .filter(Boolean)
        .join(' ')}
      data-calendar-day={key}
      ref={drop.setNodeRef}
      {...create}
    >
      <button
        aria-current={today ? 'date' : undefined}
        aria-label={dayLabel(date, locale, timeZone)}
        className="frog-calendar__month-date fb-slide-none"
        onClick={onOpenDay}
        type="button"
      >
        {date.getDate() === 1
          ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone }).format(
              date,
            )
          : date.getDate()}
      </button>
      {loading
        ? Array.from({ length: SKELETON_MONTH_BARS }, (_, index) => (
            <Skeleton aria-hidden className="frog-calendar__skeleton-bar" key={index} />
          ))
        : null}
    </div>
  );
}

export type MonthGridProps<T extends CalendarEvent> = UseCalendarProps<T> & {
  /** Phone-narrow: dots per day and the picked day's list below the grid (121 rule 2). */
  compact?: boolean;
  /** The compact day list's count, such as `11 tasks`. */
  countLabel?: (count: number) => string;
  /** The last load failed: the compact day list shows no count for an empty day. */
  failed?: boolean;
  isAllDay?: (event: T) => boolean;
  /** Draws skeleton bars in every day while the first events load. */
  loading?: boolean;
  /** Whether a panel or popover is open: a click on an empty cell then only closes it. */
  overlayOpen?: boolean;
  /** Events are loading over the shown ones: the compact day list shows no count for an empty day. */
  refreshing?: boolean;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  selectedId?: string | null;
};

function useRowHeight() {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const node = ref.current;

    if (!node) return;

    const measure = () => {
      const total = node.getBoundingClientRect().height;

      if (total > 0) setHeight(total / 6);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(measure);

    observer.observe(node);

    return () => observer.disconnect();
  }, []);

  return { ref, rowPx: height ?? DEFAULT_ROW_PX };
}

/**
 * The month grid: six week rows of day cells, with every event drawn as a one-line chip or a
 * spanning bar in rows packed once on real dates. Each day shows as many rows as its cell fits
 * and an exact "+N more" for the rest, which opens that day's list.
 */
export function MonthGrid<T extends CalendarEvent>(props: MonthGridProps<T>) {
  const calendar = useCalendar(props);
  const sensors = useSensors(
    useSensor(MouseSensor, CALENDAR_SENSORS.mouse),
    useSensor(TouchSensor, CALENDAR_SENSORS.touch),
  );

  const days = getRangeDays(calendar.range, 42);
  const active = calendar.activeEvent;
  const month = format(parseCalendarDate(props.date, props.timeZone ?? 'UTC'), 'yyyy-MM');
  const now = useNow();
  const today = now === null ? null : dayKey(now, props.timeZone ?? 'UTC');
  const grid = useRowHeight();
  const edges = useGridEdges({ area: grid.ref, calendar });
  const bars = useBarResize<T>({
    dateOnly: props.dateOnly,
    endDateOnly: props.endDateOnly,
    locale: props.locale ?? 'en-US',
    onCommit: calendar.handlers.resizeBar,
    onPreview: calendar.preview,
    timeZone: calendar.range.timeZone,
  });

  const slots = monthSlots(grid.rowPx);
  const events = new Map(calendar.events.map((event) => [event.id, event]));
  const items = toDayItems([...events.values()], calendar.range);
  const rows = packRows(items);
  const placing =
    calendar.placement?.kind === 'day'
      ? placementDays(calendar.placement, calendar.range)
      : new Set<string>();

  const canEdit = props.canEdit ?? (() => true);
  const isBar =
    props.isAllDay ??
    ((event: T) =>
      isAllDayEvent(event, { dateOnly: props.dateOnly, timeZone: calendar.range.timeZone }));

  const cellsOn = (key: string): CalendarCellEvent<T>[] =>
    calendar.cells
      .filter((cell) => cell.cell === key)
      .sort(
        (a, b) =>
          (rows.get(a.event.id) ?? 0) - (rows.get(b.event.id) ?? 0) ||
          Date.parse(a.start) - Date.parse(b.start),
      );

  return (
    <DndContext
      collisionDetection={(args) =>
        pointerWithin(args).length ? pointerWithin(args) : rectIntersection(args)
      }
      autoScroll={false}
      sensors={sensors}
      {...edges.handlers}
    >
      <div className="frog-calendar__month-weekdays">
        {days.slice(0, 7).map((day) => (
          <strong key={day.toISOString()}>
            {new Intl.DateTimeFormat(props.locale ?? 'en-US', {
              timeZone: calendar.range.timeZone,
              weekday: props.compact ? 'narrow' : 'short',
            }).format(day)}
          </strong>
        ))}
      </div>
      {props.compact ? (
        <CompactMonth
          canEdit={canEdit}
          cellsOn={cellsOn}
          countLabel={props.countLabel}
          dayLabel={(day) => dayLabel(day, props.locale ?? 'en-US', calendar.range.timeZone)}
          days={days}
          failed={props.failed}
          fetching={Boolean(props.loading || props.refreshing)}
          isBar={isBar}
          locale={props.locale ?? 'en-US'}
          month={month}
          onOpenDay={calendar.openDay}
          placing={placing}
          renderEvent={props.renderEvent}
          timeZone={calendar.range.timeZone}
          today={today}
        />
      ) : (
        <div className="frog-calendar__month-grid" ref={grid.ref}>
          {Array.from({ length: 6 }, (_, week) => {
            const weekDays = days.slice(week * 7, week * 7 + 7);
            const layout = layoutWeekRow(items, rows, {
              cap: slots,
              selectedId: props.selectedId,
              weekStart: week * 7,
            });

            return (
              <div className="frog-calendar__month-week" key={week}>
                {weekDays.map((day) => {
                  const key = format(day, 'yyyy-MM-dd');

                  return (
                    <MonthCell
                      date={day}
                      inMonth={key.startsWith(month)}
                      key={key}
                      loading={props.loading}
                      locale={props.locale ?? 'en-US'}
                      onCreate={
                        props.onCreate ? () => void calendar.handlers.createDay(key) : undefined
                      }
                      onOpenDay={() => calendar.openDay(key)}
                      overlayOpen={props.overlayOpen ?? false}
                      placing={placing.has(key)}
                      timeZone={calendar.range.timeZone}
                      today={key === today}
                    />
                  );
                })}
                <div className="frog-calendar__bars">
                  <CalendarBars
                    activeId={calendar.activeId}
                    bars={layout.bars}
                    canEdit={canEdit}
                    days={weekDays}
                    events={events}
                    isBar={isBar}
                    isPast={(event) =>
                      hasEnded(event, now, {
                        dateOnly: props.dateOnly,
                        timeZone: props.timeZone ?? 'UTC',
                      })
                    }
                    onResizeStart={calendar.barsResizable ? bars.begin : undefined}
                    renderEvent={props.renderEvent}
                    selectedId={props.selectedId}
                    top={MONTH_SLOT_METRICS.dateHeader}
                  />
                  {layout.more.map((more) => {
                    const day = weekDays[more.col];
                    const key = format(day, 'yyyy-MM-dd');

                    return (
                      <CalendarMore
                        canEdit={canEdit}
                        cell={key}
                        cells={cellsOn(key)}
                        dialogLabel={dayLabel(
                          day,
                          props.locale ?? 'en-US',
                          calendar.range.timeZone,
                        )}
                        heading={dayLabel(day, props.locale ?? 'en-US', calendar.range.timeZone)}
                        key={key}
                        layout={(event) => (isBar(event) ? BAR : LINE)}
                        onOpenDay={() => calendar.openDay(key)}
                        renderEvent={props.renderEvent}
                        style={{
                          height: DAY_BAR_HEIGHT,
                          left: columnLeft(more.col, 7),
                          top: MONTH_SLOT_METRICS.dateHeader + more.row * DAY_ROW_PITCH,
                          width: columnWidth(1, 7),
                        }}
                        variant="link"
                      >
                        +{more.ids.length} more
                      </CalendarMore>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <DragOverlay>
        {active ? (
          <div className="frog-calendar__overlay">
            <EventChip
              disabled
              dragId={`overlay:${active.id}`}
              event={active}
              layout={isBar(active) ? { variant: 'bar' } : LINE}
              renderEvent={props.renderEvent}
            />
          </div>
        ) : null}
      </DragOverlay>
      <BarResizePill label={bars.label} />
    </DndContext>
  );
}
