'use client';

import { format } from 'date-fns';
import type { PointerEvent, ReactNode } from 'react';

import type { CalendarEvent } from './core/index.js';
import { DAY_BAR_HEIGHT, DAY_ROW_PITCH, type WeekBar } from './core/layout/allDay.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import type { CalendarResizeEdge } from './useCalendar.js';

const BAR: CalendarEventLayout = { variant: 'bar' };
const LINE: CalendarEventLayout = { variant: 'line' };

/** The px offset of a week-row column, as CSS, with a 2 px gutter on each side of a bar. */
export function columnLeft(col: number, days: number): string {
  return `calc(${(col / days) * 100}% + 2px)`;
}

export function columnWidth(span: number, days: number): string {
  return `calc(${(span / days) * 100}% - 4px)`;
}

/**
 * The bars of one week row, in its overlay: each run of an event across its days, at its row.
 * A bar's drag counts days from the day under the pointer, so grabbing its third day and dropping
 * on Friday moves it by the right amount.
 */
export function CalendarBars<T extends CalendarEvent>({
  activeId,
  bars,
  canEdit,
  days,
  events,
  isBar,
  isPast,
  onResizeStart,
  renderEvent,
  selectedId,
  top,
}: {
  activeId: string | null;
  bars: WeekBar[];
  canEdit: (event: T) => boolean;
  days: Date[];
  events: Map<string, T>;
  /** Filled bars for all-day and multi-day events; a one-line chip for the rest. */
  isBar: (event: T) => boolean;
  /** Whether the event is over: its bars are dimmed. */
  isPast: (event: T) => boolean;
  /** Gives multi-day bars with an end a handle on each unclipped end (128). */
  onResizeStart?: (event: T, edge: CalendarResizeEdge, press: PointerEvent) => void;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  selectedId?: string | null;
  top: number;
}) {
  return bars.map((bar) => {
    const event = events.get(bar.id);

    if (!event) return null;

    const keys = days
      .slice(bar.startCol, bar.startCol + bar.span)
      .map((day) => format(day, 'yyyy-MM-dd'));

    const edges = [!bar.clippedLeft && 'start', !bar.clippedRight && 'end'].filter(
      (edge): edge is CalendarResizeEdge => Boolean(edge),
    );

    const resizable =
      onResizeStart && isBar(event) && event.end && canEdit(event) && edges.length > 0;

    return (
      <EventChip
        cell={keys[0]}
        cells={keys}
        className={[
          bar.clippedLeft && 'frog-calendar__event--clipped-left',
          bar.clippedRight && 'frog-calendar__event--clipped-right',
        ]
          .filter(Boolean)
          .join(' ')}
        disabled={!canEdit(event)}
        dragId={`${event.id}:${keys[0]}`}
        event={event}
        hidden={activeId === event.id}
        key={`${event.id}:${bar.startCol}`}
        layout={isBar(event) ? BAR : LINE}
        onResizeStart={resizable ? (edge, press) => onResizeStart(event, edge, press) : undefined}
        past={isPast(event)}
        renderEvent={renderEvent}
        resizeEdges={edges}
        style={{
          height: DAY_BAR_HEIGHT,
          left: columnLeft(bar.startCol, days.length),
          top: top + bar.row * DAY_ROW_PITCH,
          width: columnWidth(bar.span, days.length),
          zIndex: selectedId === event.id ? 3 : 2,
        }}
      />
    );
  });
}
