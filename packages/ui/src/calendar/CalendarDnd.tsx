'use client';

import {
  type CollisionDetection,
  DndContext,
  type DndContextProps,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { ReactNode } from 'react';

import type { CalendarEvent } from './core/index.js';
import { type CalendarEventLayout, EventChip } from './EventChip.js';
import { type BarResizeLabel, BarResizePill } from './useBarResize.js';

/**
 * The grid's drag sensors: a mouse drag starts after 5 px; a finger must rest on a chip for
 * 400 ms (6 px slack) to lift it, so a swipe scrolls the grid instead (121 rule 5).
 */
export const CALENDAR_SENSORS = {
  mouse: { activationConstraint: { distance: 5 } },
  touch: { activationConstraint: { delay: 400, tolerance: 6 } },
} as const;

const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);

  return hits.length ? hits : rectIntersection(args);
};

/**
 * What dragging needs around a calendar grid: the sensors, the target under the pointer, the
 * floating copy of the dragged event and the label that follows a bar resize.
 */
export function CalendarDnd<T extends CalendarEvent>({
  active,
  children,
  handlers,
  layout,
  renderEvent,
  resizeLabel,
}: {
  /** The dragged event, drawn as a floating copy; `null` draws none. */
  active: T | null;
  children: ReactNode;
  handlers: Pick<
    DndContextProps,
    'onDragCancel' | 'onDragEnd' | 'onDragMove' | 'onDragOver' | 'onDragStart'
  >;
  /** How the floating copy is drawn. */
  layout?: (event: T) => CalendarEventLayout;
  renderEvent: (event: T, layout?: CalendarEventLayout) => ReactNode;
  resizeLabel: BarResizeLabel | null;
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, CALENDAR_SENSORS.mouse),
    useSensor(TouchSensor, CALENDAR_SENSORS.touch),
  );

  return (
    <DndContext
      autoScroll={false}
      collisionDetection={underPointer}
      sensors={sensors}
      {...handlers}
    >
      {children}
      <DragOverlay>
        {active ? (
          <div className="frog-calendar__overlay">
            <EventChip
              disabled
              dragId={`overlay:${active.id}`}
              event={active}
              layout={layout?.(active)}
              renderEvent={renderEvent}
            />
          </div>
        ) : null}
      </DragOverlay>
      <BarResizePill label={resizeLabel} />
    </DndContext>
  );
}
