'use client';

import type { DragEndEvent, DragMoveEvent, DragOverEvent, DragStartEvent } from '@dnd-kit/core';
import type { RefObject } from 'react';
import { useRef } from 'react';

import type { ColumnAutoScroll } from './useColumnGestures.js';
import { type EdgePoint, useEdgeAutoScroll, useEdgePaging } from './useEdgeAutoScroll.js';

type DragCalendar = {
  handlers: {
    onDragCancel: () => void;
    onDragEnd: (drag: DragEndEvent) => Promise<void> | void;
    onDragMove: (drag: DragMoveEvent) => void;
    onDragOver: (drag: DragOverEvent) => void;
    onDragStart: (drag: DragStartEvent) => void;
  };
  navigate: (direction: 'next' | 'previous') => void;
  pointerAt: (drag: Pick<DragMoveEvent, 'activatorEvent' | 'delta'>) => EdgePoint | null;
  refreshMove: () => void;
};

/**
 * One edge loop for a calendar grid (115, §9): it scrolls `scroller` near its top and bottom
 * during a create, resize or move, and pages the calendar while a moved chip rests at a side of
 * `area`. Returns the DndContext handlers for moves and the auto-scroll a day column uses.
 */
export function useGridEdges({
  area,
  calendar,
  scroller,
}: {
  area: RefObject<HTMLElement | null>;
  calendar: DragCalendar;
  scroller?: RefObject<HTMLElement | null>;
}): { autoScroll: ColumnAutoScroll; handlers: DragCalendar['handlers'] } {
  const frame = useRef<(() => void) | null>(null);
  const empty = useRef<HTMLElement | null>(null);
  const edge = useEdgeAutoScroll({
    onFrame: () => frame.current?.(),
    scroller: scroller ?? empty,
  });

  const paging = useEdgePaging({
    area,
    onPage: (direction) => calendar.navigate(direction > 0 ? 'next' : 'previous'),
  });

  const stop = () => {
    edge.end();
    paging.end();
    frame.current = null;
  };

  const { handlers } = calendar;

  return {
    autoScroll: {
      begin: (origin, redraw) => {
        frame.current = redraw;
        edge.begin(origin);
      },
      end: stop,
      move: edge.move,
    },
    handlers: {
      ...handlers,
      onDragCancel: () => {
        stop();
        handlers.onDragCancel();
      },
      onDragEnd: (drag) => {
        stop();

        return handlers.onDragEnd(drag);
      },
      onDragMove: (drag) => {
        handlers.onDragMove(drag);
        const point = calendar.pointerAt(drag);

        if (!point) return;

        paging.move(point);
        edge.move(point);
      },
      onDragStart: (drag) => {
        handlers.onDragStart(drag);
        const point = calendar.pointerAt({ ...drag, delta: { x: 0, y: 0 } });

        if (!point) return;

        frame.current = calendar.refreshMove;
        edge.begin(point);
      },
    },
  };
}
