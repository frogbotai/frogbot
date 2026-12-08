'use client';

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { format } from 'date-fns';
import type { CSSProperties, ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

import { Skeleton } from '../components/skeleton.js';
import { AllDayRow } from './AllDayRow.js';
import { type CalendarEvent, getRangeDays, toDayItems } from './core/index.js';
import { allDayHeight, layoutWeekRow, packRows } from './core/layout/allDay.js';
import { DayColumn } from './DayColumn.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import { SKELETON_HOURS } from './skeleton.js';
import { isAllDayEvent, placementDays, useCalendar, type UseCalendarProps } from './useCalendar.js';

export type TimeGridProps<T extends CalendarEvent> = UseCalendarProps<T> & {
  hourHeight?: number;
  isAllDay?: (event: T) => boolean;
  /** Draws skeleton chips in every day while the first events load. */
  loading?: boolean;
  /** Week and day pass the chip's layout; month and the all-day row pass none. */
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  /** The open record: drawn above the others and never folded into a "+N". */
  selectedId?: string | null;
  /** Whether the all-day row shows every row instead of its cap; saved per user by the admin. */
  allDayExpanded?: boolean;
  onAllDayExpandedChange?: (expanded: boolean) => void;
};

const TIMES_PX = 64;
const NARROW_CALENDAR_PX = 600;

const DEFAULT_COLUMN_PX = 200;

function useColumnWidth(dayCount: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const node = ref.current;

    if (!node) return;

    const measure = () => {
      const total = node.getBoundingClientRect().width;

      if (total > 0) setWidth(total / dayCount);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(measure);

    observer.observe(node);

    return () => observer.disconnect();
  }, [dayCount]);

  return { ref, width: width ?? DEFAULT_COLUMN_PX };
}

export function TimeGrid<T extends CalendarEvent>(props: TimeGridProps<T>) {
  const calendar = useCalendar(props);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const dayCount = props.mode === 'day' ? 1 : 7;
  const days = getRangeDays(calendar.range, dayCount);
  const isAllDay =
    props.isAllDay ??
    ((event: T) =>
      isAllDayEvent(event, { dateOnly: props.dateOnly, timeZone: calendar.range.timeZone }));

  const timed = calendar.cells.filter(({ event }) => !isAllDay(event));
  const active = calendar.events.find((event) => event.id === calendar.activeId);
  const hourHeight = props.hourHeight ?? 56;
  const columns = useColumnWidth(dayCount);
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
  const cap = columns.width * dayCount + TIMES_PX < NARROW_CALENDAR_PX ? 3 : 4;
  const allDayLayout = layoutWeekRow(allDayItems, packRows(allDayItems), {
    cap: expanded ? Infinity : cap,
    days: dayCount,
    selectedId: props.selectedId,
    weekStart: 0,
  });

  const allDayPx = allDayHeight(allDayLayout.rows, { cap, expanded });
  const scroller = useRef<HTMLDivElement>(null);
  const allDayRow = useRef<HTMLDivElement>(null);
  const drawnAllDayPx = useRef<number | null>(null);

  useLayoutEffect(() => {
    const drawn = allDayRow.current?.getBoundingClientRect().height ?? 0;
    const change = drawnAllDayPx.current === null ? 0 : drawn - drawnAllDayPx.current;

    drawnAllDayPx.current = drawn;

    if (change && scroller.current && calendar.activeId === null) {
      scroller.current.scrollTop += change;
    }
  }, [allDayPx, calendar.activeId]);

  return (
    <DndContext
      collisionDetection={(args) =>
        pointerWithin(args).length ? pointerWithin(args) : rectIntersection(args)
      }
      sensors={sensors}
      {...calendar.handlers}
    >
      <div
        className={`frog-calendar__time-grid${dayCount === 1 ? ' frog-calendar__time-grid--day' : ''}`}
        style={{ '--frog-calendar-days': dayCount } as CSSProperties}
      >
        <div className="frog-calendar__days-header">
          <span />
          {days.map((day) => (
            <strong key={day.toISOString()}>{format(day, 'EEE d')}</strong>
          ))}
        </div>
        <AllDayRow
          activeId={calendar.activeId}
          canEdit={props.canEdit ?? (() => true)}
          days={days}
          events={allDayEvents}
          expanded={expanded && allDayLayout.rows > cap}
          height={allDayPx}
          layout={allDayLayout}
          onExpandedChange={setExpanded}
          placing={
            calendar.placement?.kind === 'day'
              ? placementDays(calendar.placement, calendar.range)
              : new Set()
          }
          renderEvent={props.renderEvent}
          rowRef={allDayRow}
          selectedId={props.selectedId}
        />
        <div className="frog-calendar__time-scroll" ref={scroller}>
          <div className="frog-calendar__times" style={{ height: hourHeight * 24 }}>
            {Array.from({ length: 24 }, (_, hour) => (
              <span key={hour} style={{ top: hour * hourHeight }}>
                {format(new Date(2000, 0, 1, hour), 'ha')}
              </span>
            ))}
          </div>
          <div
            className="frog-calendar__day-columns"
            ref={columns.ref}
            style={{ gridTemplateColumns: `repeat(${dayCount}, minmax(0, 1fr))` }}
          >
            {days.map((day) => {
              const key = format(day, 'yyyy-MM-dd');

              return (
                <DayColumn
                  activeId={calendar.activeId}
                  canCreate={Boolean(props.onCreate)}
                  canEdit={props.canEdit ?? (() => true)}
                  columnPx={columns.width}
                  create={calendar.handlers.create}
                  date={day}
                  hourHeight={hourHeight}
                  key={key}
                  nowTimeZone={props.timeZone ?? 'UTC'}
                  placement={calendar.placement}
                  renderEvent={props.renderEvent}
                  resizable={calendar.resizable}
                  resize={calendar.handlers.resize}
                  segments={timed.filter((cell) => cell.cell === key)}
                  selectedId={props.selectedId}
                  snap={props.snap ?? 30}
                  timeZone={calendar.range.timeZone}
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
                  {SKELETON_HOURS.filter((_, slot) => (slot + index) % 2 === 0).map((hour) => (
                    <Skeleton
                      className="frog-calendar__skeleton-chip"
                      key={hour}
                      style={{ height: hourHeight, top: hour * hourHeight }}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <DragOverlay>
        {active ? (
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
    </DndContext>
  );
}
