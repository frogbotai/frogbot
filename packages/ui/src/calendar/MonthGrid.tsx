'use client';

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { addDays, format } from 'date-fns';
import type { ReactNode } from 'react';

import { Skeleton } from '../components/skeleton.js';
import { CalendarMore } from './CalendarMore.js';
import {
  type CalendarCellEvent,
  type CalendarEvent,
  getRangeDays,
  parseCalendarDate,
} from './core/index.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import { SKELETON_MONTH_BARS } from './skeleton.js';
import { type CalendarPlacement, useCalendar, type UseCalendarProps } from './useCalendar.js';

function MonthCell<T extends CalendarEvent>({
  activeId,
  canEdit,
  cells,
  date,
  loading,
  placement,
  renderEvent,
}: {
  activeId: string | null;
  canEdit: (event: T) => boolean;
  cells: CalendarCellEvent<T>[];
  date: Date;
  loading?: boolean;
  placement: CalendarPlacement | null;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
}) {
  const key = format(date, 'yyyy-MM-dd');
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

  const visible = cells.slice(0, 3);

  return (
    <div
      className={`frog-calendar__month-cell${placement?.key === key ? ' frog-calendar__month-cell--placing' : ''}`}
      ref={drop.setNodeRef}
    >
      <span className="frog-calendar__month-date">{format(date, 'd')}</span>
      {loading
        ? Array.from({ length: SKELETON_MONTH_BARS }, (_, index) => (
            <Skeleton aria-hidden className="frog-calendar__skeleton-bar" key={index} />
          ))
        : null}
      {visible.map(({ event }) => (
        <EventChip
          cell={key}
          disabled={!canEdit(event)}
          dragId={`${event.id}:${key}`}
          event={event}
          hidden={activeId === event.id}
          key={event.id}
          renderEvent={renderEvent}
        />
      ))}
      {cells.length > visible.length ? (
        <CalendarMore
          canEdit={canEdit}
          cell={key}
          cells={cells}
          variant="link"
          dialogLabel={format(date, 'EEEE, MMMM d')}
          heading={format(date, 'EEE d')}
          renderEvent={renderEvent}
        >
          +{cells.length - visible.length} more
        </CalendarMore>
      ) : null}
      {placement?.key === key ? <div className="frog-calendar__month-preview" /> : null}
    </div>
  );
}

export type MonthGridProps<T extends CalendarEvent> = UseCalendarProps<T> & {
  /** Draws skeleton bars in every day while the first events load. */
  loading?: boolean;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
};

export function MonthGrid<T extends CalendarEvent>(props: MonthGridProps<T>) {
  const calendar = useCalendar(props);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const days = getRangeDays(calendar.range, 42);
  const active = calendar.events.find((event) => event.id === calendar.activeId);
  const month = format(parseCalendarDate(props.date, props.timeZone ?? 'UTC'), 'yyyy-MM');

  return (
    <DndContext
      collisionDetection={(args) =>
        pointerWithin(args).length ? pointerWithin(args) : rectIntersection(args)
      }
      sensors={sensors}
      {...calendar.handlers}
    >
      <div className="frog-calendar__month-weekdays">
        {days.slice(0, 7).map((day) => (
          <strong key={day.toISOString()}>{format(day, 'EEE')}</strong>
        ))}
      </div>
      <div className="frog-calendar__month-grid">
        {days.map((day) => {
          const key = format(day, 'yyyy-MM-dd');

          return (
            <div className={key.startsWith(month) ? '' : 'frog-calendar__month-outside'} key={key}>
              <MonthCell
                activeId={calendar.activeId}
                canEdit={props.canEdit ?? (() => true)}
                cells={calendar.cells.filter((cell) => cell.cell === key)}
                date={day}
                loading={props.loading}
                placement={calendar.placement}
                renderEvent={props.renderEvent}
              />
            </div>
          );
        })}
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
