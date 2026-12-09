'use client';

import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

/** How near an edge of the scroller, in px, the pointer must be for it to scroll (§9). */
export const EDGE_ZONE_PX = 32;

/** How far, in px, the pointer must have moved toward an edge before that edge scrolls (§9). */
export const EDGE_MIN_TRAVEL_PX = 20;

/** The fastest scroll, in px per frame, with the pointer at the very edge (§9). */
export const EDGE_MAX_SPEED = 18;

/** How long, in ms, the pointer rests at a side edge before the calendar pages (§9). */
export const EDGE_PAGE_DELAY_MS = 600;

/** How often, in ms, the calendar keeps paging while the pointer stays at a side edge. */
export const EDGE_PAGE_REPEAT_MS = 700;

/** How near the side of the day area, in px on either side of it, the pointer must be to page. */
export const EDGE_PAGE_ZONE_PX = 24;

export type EdgePoint = { x: number; y: number };

export type EdgeRect = { bottom: number; left: number; right: number; top: number };

/**
 * The scroll speed for a pointer `distance` px from an edge after `travelledToward` px of travel
 * toward it: 0 outside the zone or before 20 px of travel, else `ceil(18 × (1 − d / 32))`.
 */
export function edgeScrollSpeed({
  distance,
  travelledToward,
}: {
  distance: number;
  travelledToward: number;
}): number {
  if (distance >= EDGE_ZONE_PX || travelledToward < EDGE_MIN_TRAVEL_PX) return 0;

  return Math.ceil(EDGE_MAX_SPEED * (1 - Math.max(0, distance) / EDGE_ZONE_PX));
}

/**
 * The px to scroll this frame for a pointer in a scroller's box, negative toward the start. A
 * pointer above the box, such as over the all-day row, never scrolls up (115 rule 5); one left of
 * it, such as over the timeline's band column, scrolls left at full speed (309 rule 6).
 */
export function edgeScrollDelta(
  rect: EdgeRect,
  origin: EdgePoint,
  pointer: EdgePoint,
  axis: 'x' | 'y' = 'y',
): number {
  const [start, end, at, from] =
    axis === 'y'
      ? [rect.top, rect.bottom, pointer.y, origin.y]
      : [rect.left, rect.right, pointer.x, origin.x];

  const down = edgeScrollSpeed({ distance: end - at, travelledToward: at - from });

  if (down || (axis === 'y' && at < start)) return down;

  return -edgeScrollSpeed({ distance: at - start, travelledToward: from - at });
}

/**
 * Scrolls `scroller` while a gesture's pointer rests near its edge (§9), one frame at a time, and
 * calls `onFrame` after each scroll so the gesture can re-read the content under the pointer. The
 * edges are the scroller's box, or `area`'s when something sticky covers part of it, such as the
 * timeline's band column.
 */
export function useEdgeAutoScroll({
  area,
  axis = 'y',
  onFrame,
  scroller,
}: {
  area?: () => EdgeRect | undefined;
  axis?: 'x' | 'y';
  onFrame: (pointer: EdgePoint) => void;
  scroller: RefObject<HTMLElement | null>;
}): { begin: (origin: EdgePoint) => void; end: () => void; move: (pointer: EdgePoint) => void } {
  const state = useRef<{ frame: number; origin: EdgePoint; pointer: EdgePoint } | null>(null);
  const frameRef = useRef(onFrame);
  frameRef.current = onFrame;
  const areaRef = useRef(area);
  areaRef.current = area;

  const end = () => {
    if (state.current) cancelAnimationFrame(state.current.frame);
    state.current = null;
  };

  useEffect(() => end, []);

  const tick = () => {
    const current = state.current;
    const node = scroller.current;

    if (!current || !node) return;

    const delta = edgeScrollDelta(
      areaRef.current?.() ?? node.getBoundingClientRect(),
      current.origin,
      current.pointer,
      axis,
    );

    if (delta) {
      const before = axis === 'y' ? node.scrollTop : node.scrollLeft;

      if (axis === 'y') node.scrollTop = before + delta;
      else node.scrollLeft = before + delta;

      if ((axis === 'y' ? node.scrollTop : node.scrollLeft) !== before) {
        frameRef.current(current.pointer);
      }
    }

    current.frame = requestAnimationFrame(tick);
  };

  return {
    begin: (origin) => {
      end();
      state.current = { frame: 0, origin, pointer: origin };
      state.current.frame = requestAnimationFrame(tick);
    },
    end,
    move: (pointer) => {
      if (state.current) state.current.pointer = pointer;
    },
  };
}

/**
 * Pages the calendar while a moved chip rests at the side of the day area: after 600 ms there,
 * then every 700 ms, `onPage` gets -1 at the left edge and 1 at the right (§9 rule 4).
 */
export function useEdgePaging({
  area,
  onPage,
}: {
  area: RefObject<HTMLElement | null>;
  onPage: (direction: -1 | 1) => void;
}): { end: () => void; move: (pointer: EdgePoint) => void } {
  const timer = useRef<{ direction: -1 | 1; id: number } | null>(null);
  const pageRef = useRef(onPage);
  pageRef.current = onPage;

  const end = () => {
    if (timer.current) window.clearTimeout(timer.current.id);
    timer.current = null;
  };

  useEffect(() => end, []);

  const schedule = (direction: -1 | 1, delay: number) => {
    timer.current = {
      direction,
      id: window.setTimeout(() => {
        pageRef.current(direction);
        schedule(direction, EDGE_PAGE_REPEAT_MS);
      }, delay),
    };
  };

  return {
    end,
    move: (pointer) => {
      const rect = area.current?.getBoundingClientRect();
      const near = (edge: number) => Math.abs(pointer.x - edge) <= EDGE_PAGE_ZONE_PX;
      const button = document
        .elementsFromPoint(pointer.x, pointer.y)
        .find(
          (element): element is HTMLElement =>
            element instanceof HTMLElement &&
            'calendarPage' in element.dataset &&
            element.closest('.frog-calendar') === area.current?.closest('.frog-calendar'),
        );

      const direction = button
        ? (Number(button.dataset.calendarPage) as -1 | 1)
        : !rect || pointer.y < rect.top || pointer.y > rect.bottom
          ? null
          : near(rect.left)
            ? -1
            : near(rect.right)
              ? 1
              : null;

      if (direction === (timer.current?.direction ?? null)) return;

      end();
      if (direction) schedule(direction, EDGE_PAGE_DELAY_MS);
    },
  };
}
