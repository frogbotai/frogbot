'use client';

import { useDraggable } from '@dnd-kit/core';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';

import type { CalendarEvent } from './core/index.js';
import type { CalendarResizeEdge } from './useCalendar.js';

const EDGES: CalendarResizeEdge[] = ['start', 'end'];

/** How much a timed chip can show, from its drawn size: what `renderEvent` gets in week and day. */
export type CalendarEventLayout = {
  /** `compact` is one row, `Title · 9a`; `regular` has a title, a time line and field rows. */
  density: 'compact' | 'regular';
  /** Whole field rows that fit under a one-line title and the time line. */
  fieldRows: number;
  /** Title lines that fit above the time line. */
  lines: number;
  /** Under 90 px wide: drop icons and keep the text. */
  narrow: boolean;
};

/**
 * One event on the calendar grid: draggable, resizable at its edges, and focusable. Enter or
 * Space runs `onClick`, or, without one, clicks the rendered event, so content that opens the
 * record on click opens it from the keyboard too.
 */
export function EventChip<T extends CalendarEvent>({
  cell,
  disabled,
  dragId,
  event,
  hidden,
  layout,
  onClick,
  onResizeStart,
  renderEvent,
  resizeEdges = EDGES,
  style,
}: {
  /** The day cell this chip is drawn in, so a drag between days shifts by the right amount. */
  cell?: string;
  disabled?: boolean;
  dragId?: string;
  event: T;
  hidden?: boolean;
  layout?: CalendarEventLayout;
  onClick?: () => void;
  onResizeStart?: (edge: CalendarResizeEdge, event: PointerEvent) => void;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  resizeEdges?: CalendarResizeEdge[];
  style?: CSSProperties;
}) {
  const drag = useDraggable({
    data: { cell, eventId: event.id },
    disabled,
    id: dragId ?? event.id,
  });

  const resize = (edge: CalendarResizeEdge) => (pointer: PointerEvent) => {
    pointer.stopPropagation();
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
        layout?.density === 'compact' && 'frog-calendar__event--compact',
        (hidden || drag.isDragging) && 'frog-calendar__event--dragging',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={onClick}
      onKeyDown={onKeyDown}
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
              onPointerDown={resize(edge)}
              type="button"
            />
          ))
        : null}
    </div>
  );
}
