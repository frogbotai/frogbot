'use client';

import { useDraggable } from '@dnd-kit/core';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { useRef } from 'react';

import type { CalendarEvent } from './core/index.js';
import type { CalendarResizeEdge } from './useCalendar.js';

const EDGES: CalendarResizeEdge[] = ['start', 'end'];

/**
 * How an event is drawn, which `renderEvent` gets: a `grid` chip in week and day, sized from its
 * drawn size; a one-line `line` in month cells and "+N" lists (`● 9a Title`); or a filled `bar`
 * for all-day and multi-day events.
 */
export type CalendarEventLayout =
  | {
      /** `compact` is one row, `Title · 9a`; `regular` has a title, a time line and field rows. */
      density: 'compact' | 'regular';
      /** The event goes on past this day's midnight: its time reads `11p ↦`. */
      endsAfter?: boolean;
      /** Whole field rows that fit under a one-line title and the time line. */
      fieldRows: number;
      /** Title lines that fit above the time line. */
      lines: number;
      /** Under 90 px wide: drop icons and keep the text. */
      narrow: boolean;
      /** The event began before this day: its time reads `↦ 2a`. */
      startsBefore?: boolean;
      variant: 'grid';
    }
  | { variant: 'bar' | 'line' };

/**
 * One event on the calendar grid: draggable, resizable at its edges, and focusable. Enter or
 * Space runs `onClick`, or, without one, clicks the rendered event, so content that opens the
 * record on click opens it from the keyboard too.
 */
export function EventChip<T extends CalendarEvent>({
  cell,
  cells,
  className,
  disabled,
  dragId,
  event,
  hidden,
  layout,
  onClick,
  onResizeStart,
  past,
  renderEvent,
  resizeEdges = EDGES,
  style,
}: {
  /** The day cell this chip is drawn in, so a drag between days shifts by the right amount. */
  cell?: string;
  /** The days a bar spans, left to right: a drag then counts from the day under the pointer. */
  cells?: string[];
  className?: string;
  disabled?: boolean;
  dragId?: string;
  event: T;
  hidden?: boolean;
  layout?: CalendarEventLayout;
  onClick?: () => void;
  onResizeStart?: (edge: CalendarResizeEdge, event: PointerEvent) => void;
  /** The event ended before now: drawn with a dimmed tint. */
  past?: boolean;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  resizeEdges?: CalendarResizeEdge[];
  style?: CSSProperties;
}) {
  const grabbed = useRef<string | undefined>(undefined);
  const drag = useDraggable({
    data: {
      get cell() {
        return grabbed.current ?? cell;
      },
      eventId: event.id,
    },
    disabled,
    id: dragId ?? event.id,
  });

  const onPointerDown = (pointer: PointerEvent<HTMLDivElement>) => {
    if (cells?.length) {
      const rect = pointer.currentTarget.getBoundingClientRect();
      const index = Math.floor(((pointer.clientX - rect.left) / (rect.width || 1)) * cells.length);

      grabbed.current = cells[Math.min(cells.length - 1, Math.max(0, index))];
    }

    drag.listeners?.onPointerDown?.(pointer);
  };

  const resize = (edge: CalendarResizeEdge) => (pointer: PointerEvent) => {
    pointer.stopPropagation();
    pointer.preventDefault();
    onResizeStart?.(edge, pointer);
  };

  const onKeyDown = (keyboard: KeyboardEvent) => {
    if (
      keyboard.target !== keyboard.currentTarget ||
      (keyboard.key !== 'Enter' && keyboard.key !== ' ')
    ) {
      return;
    }

    keyboard.preventDefault();

    if (onClick) onClick();
    else if (keyboard.currentTarget.firstElementChild instanceof HTMLElement) {
      keyboard.currentTarget.firstElementChild.click();
    }
  };

  return (
    <div
      {...drag.attributes}
      {...drag.listeners}
      aria-current={event.current || undefined}
      className={[
        'frog-calendar__event',
        past && 'frog-calendar__event--past',
        layout?.variant === 'grid' &&
          layout.density === 'compact' &&
          'frog-calendar__event--compact',
        layout && layout.variant !== 'grid' && `frog-calendar__event--${layout.variant}`,
        (hidden || drag.isDragging) && 'frog-calendar__event--dragging',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      ref={drag.setNodeRef}
      style={
        {
          '--frog-calendar-event-color': event.color,
          ...style,
        } as CSSProperties
      }
    >
      {renderEvent(event, layout)}
      {!disabled && onResizeStart
        ? resizeEdges.map((edge) => (
            <button
              aria-label={`Resize ${edge}`}
              className={`frog-calendar__resize frog-calendar__resize--${edge} fb-slide-none`}
              key={edge}
              onClick={(click) => click.stopPropagation()}
              onMouseDown={(mouse) => mouse.stopPropagation()}
              onTouchStart={(touch) => touch.stopPropagation()}
              onPointerDown={resize(edge)}
              type="button"
            />
          ))
        : null}
    </div>
  );
}
