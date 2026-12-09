'use client';

import { useDroppable } from '@dnd-kit/core';
import { addDays, format } from 'date-fns';
import type { CSSProperties, PointerEvent, ReactNode, Ref } from 'react';

import { CalendarBars, columnLeft, columnWidth } from './CalendarBars.js';
import type { CalendarEvent } from './core/index.js';
import { DAY_BAR_HEIGHT, DAY_ROW_PITCH, type WeekRowLayout } from './core/layout/allDay.js';
import type { CalendarEventLayout } from './EventChip.js';
import type { CalendarPlacement, CalendarResizeEdge } from './useCalendar.js';
import { useCellCreate } from './useGesture.js';

const TOP_PAD = 2;

function AllDayCell({
  day,
  onCreate,
  overlayOpen,
  placing,
}: {
  day: Date;
  onCreate?: (day: string) => void;
  overlayOpen: boolean;
  placing: boolean;
}) {
  const key = format(day, 'yyyy-MM-dd');
  const create = useCellCreate(overlayOpen, onCreate ? () => onCreate(key) : undefined);
  const drop = useDroppable({
    data: {
      slotAt: (): CalendarPlacement => ({
        end: addDays(day, 1).toISOString(),
        key,
        kind: 'day',
        start: day.toISOString(),
      }),
    },
    id: `all-day-${key}`,
  });

  return (
    <div
      className={[
        'frog-calendar__all-day-cell',
        placing && 'frog-calendar__all-day-cell--placing',
        onCreate && 'frog-calendar__all-day-cell--creatable',
      ]
        .filter(Boolean)
        .join(' ')}
      data-calendar-day={key}
      ref={drop.setNodeRef}
      {...create}
    />
  );
}

/**
 * The all-day row: spanning bars packed into rows, capped (4 rows, 3 on a narrow calendar) with a
 * per-day "+N" that expands the row, and "Show less" to collapse it again.
 */
export function AllDayRow<T extends CalendarEvent>({
  activeId,
  canEdit,
  days,
  events,
  expanded,
  height,
  isPast,
  layout,
  onCreate,
  onExpandedChange,
  onResizeStart,
  overlayOpen = false,
  placing,
  renderEvent,
  rowRef,
  selectedId,
}: {
  activeId: string | null;
  canEdit: (event: T) => boolean;
  days: Date[];
  events: Map<string, T>;
  expanded: boolean;
  height: number;
  isPast: (event: T) => boolean;
  layout: WeekRowLayout;
  /** Creates a whole-day item on a clicked empty day (113). */
  onCreate?: (day: string) => void;
  onExpandedChange: (expanded: boolean) => void;
  /** Starts stretching a bar by one end (128). */
  onResizeStart?: (event: T, edge: CalendarResizeEdge, press: PointerEvent) => void;
  overlayOpen?: boolean;
  placing: Set<string>;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  /** The row's element, so the grid can move by the height actually drawn. */
  rowRef?: Ref<HTMLDivElement>;
  selectedId?: string | null;
}) {
  return (
    <div
      className={`frog-calendar__all-day${expanded ? ' frog-calendar__all-day--expanded' : ''}`}
      ref={rowRef}
      style={{ '--frog-calendar-all-day-height': `${height}px` } as CSSProperties}
    >
      <div className="frog-calendar__all-day-label">
        <span>All day</span>
        {expanded ? (
          <button
            className="frog-calendar__all-day-less fb-slide-up-1"
            onClick={() => onExpandedChange(false)}
            type="button"
          >
            Show less
          </button>
        ) : null}
      </div>
      {days.map((day) => (
        <AllDayCell
          day={day}
          key={day.toISOString()}
          onCreate={onCreate}
          overlayOpen={overlayOpen}
          placing={placing.has(format(day, 'yyyy-MM-dd'))}
        />
      ))}
      <div className="frog-calendar__bars" style={{ height }}>
        <CalendarBars
          activeId={activeId}
          bars={layout.bars}
          canEdit={canEdit}
          days={days}
          events={events}
          isBar={() => true}
          isPast={isPast}
          onResizeStart={onResizeStart}
          renderEvent={renderEvent}
          selectedId={selectedId}
          top={TOP_PAD}
        />
        {layout.more.map((more) => (
          <button
            aria-label={`${more.ids.length} more on ${format(days[more.col], 'EEEE, MMMM d')}: show all`}
            className="frog-calendar__all-day-more fb-slide-right-1"
            key={more.col}
            onClick={() => onExpandedChange(true)}
            style={{
              height: DAY_BAR_HEIGHT,
              left: columnLeft(more.col, days.length),
              top: TOP_PAD + more.row * DAY_ROW_PITCH,
              width: columnWidth(1, days.length),
            }}
            type="button"
          >
            +{more.ids.length}
          </button>
        ))}
      </div>
    </div>
  );
}
