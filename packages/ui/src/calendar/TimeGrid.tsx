'use client';

import { TZDate } from '@date-fns/tz';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { addDays, format } from 'date-fns';
import type { CSSProperties, ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

import { Skeleton } from '../components/skeleton.js';
import { AllDayRow } from './AllDayRow.js';
import { type CalendarEvent, getRangeDays } from './core/index.js';
import { DayColumn } from './DayColumn.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import { SKELETON_HOURS } from './skeleton.js';
import { useCalendar, type UseCalendarProps } from './useCalendar.js';

export type TimeGridProps<T extends CalendarEvent> = UseCalendarProps<T> & {
  hourHeight?: number;
  isAllDay?: (event: T) => boolean;
  /** Draws skeleton chips in every day while the first events load. */
  loading?: boolean;
  /** Week and day pass the chip's layout; month and the all-day row pass none. */
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  /** The open record: drawn above the others and never folded into a "+N". */
  selectedId?: string | null;
};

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
  const isAllDay = props.dateOnly
    ? () => true
    : (props.isAllDay ??
      ((event: T) =>
        Date.parse(event.end ?? event.start) >=
        addDays(new TZDate(Date.parse(event.start), calendar.range.timeZone), 1).getTime()));

  const allDay = calendar.cells.filter(({ event }) => isAllDay(event));
  const timed = calendar.cells.filter(({ event }) => !isAllDay(event));
  const active = calendar.events.find((event) => event.id === calendar.activeId);
  const hourHeight = props.hourHeight ?? 56;
  const columns = useColumnWidth(dayCount);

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
          cells={allDay}
          days={days}
          renderEvent={props.renderEvent}
        />
        <div className="frog-calendar__time-scroll">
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
