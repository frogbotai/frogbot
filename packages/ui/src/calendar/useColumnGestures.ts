'use client';

import type { PointerEvent } from 'react';
import { useRef, useState } from 'react';

import { clickRange, createDraft, snapStep } from './core/gesture.js';
import type { CalendarEvent } from './core/index.js';
import {
  type CalendarChange,
  type CalendarResizeEdge,
  resizeCalendarEvent,
} from './useCalendar.js';
import { popoverOpen, trackGesture, useSnapKeys } from './useGesture.js';

const LONG_PRESS_MS = 400;
const LONG_PRESS_TOLERANCE_PX = 6;

/** A range drawn on the grid that is not a record yet, or a record's new place while moving. */
export type CalendarDraft = { end: number; start: number };

/** The time grid's edge auto-scroll (115): `redraw` runs after each scrolled frame. */
export type ColumnAutoScroll = {
  begin: (origin: { x: number; y: number }, redraw: () => void) => void;
  end: () => void;
  move: (pointer: { x: number; y: number }) => void;
};

/**
 * Create and resize in one day column (112–114): a drag draws a snapped draft, a click creates
 * `defaultDuration` minutes, a long-press starts a create on touch, and a resize previews its new
 * edge. Alt snaps to 5 minutes and Shift to 60, read again as the keys change.
 */
export function useColumnGestures<T extends CalendarEvent>({
  autoScroll,
  canCreate,
  create,
  day: key,
  defaultDuration,
  instantAt,
  overlayOpen,
  resize,
  snap,
  timeZone,
}: {
  autoScroll?: ColumnAutoScroll;
  canCreate: boolean;
  create: (range: CalendarDraft) => void;
  /** The column's day, `yyyy-MM-dd`. */
  day: string;
  defaultDuration: number;
  /** The instant at a pointer's height in the column, not snapped. */
  instantAt: (clientY: number) => number;
  overlayOpen: boolean;
  resize: (event: T, edge: CalendarResizeEdge, instant: string, snap: number) => void;
  snap: number;
  timeZone: string;
}) {
  const [preview, setPreview] = useState<CalendarChange<T> | null>(null);
  const [draft, setDraft] = useState<CalendarDraft | null>(null);
  const [edge, setEdge] = useState<CalendarResizeEdge | null>(null);
  const redraw = useRef<(() => void) | null>(null);
  const overlay = useRef(overlayOpen);
  overlay.current = overlayOpen;
  const keys = useSnapKeys(() => redraw.current?.());
  const step = () => snapStep(snap, keys.current);

  const startCreate = (
    column: HTMLDivElement,
    press: { clientX: number; clientY: number; pointerId: number },
    longPress: boolean,
  ) => {
    const anchor = instantAt(press.clientY);
    let last = press.clientY;
    const draw = () =>
      setDraft(createDraft({ anchor, day: key, pointer: instantAt(last), step: step(), timeZone }));

    redraw.current = draw;
    if (longPress) draw();
    autoScroll?.begin({ x: press.clientX, y: press.clientY }, draw);

    trackGesture({
      dragging: longPress,
      element: column,
      onCancel: () => {
        autoScroll?.end();
        redraw.current = null;
        setDraft(null);
      },
      onDrag: (point) => {
        last = point.y;
        autoScroll?.move(point);
        draw();
      },
      onEnd: (point, dragged) => {
        autoScroll?.end();
        redraw.current = null;
        setDraft(null);

        if (dragged) {
          last = point.y;

          return create(
            createDraft({ anchor, day: key, pointer: instantAt(last), step: step(), timeZone }),
          );
        }

        create(clickRange({ at: anchor, duration: defaultDuration, step: step(), timeZone }));
      },
      press,
    });
  };

  const beginCreate = (pointer: PointerEvent<HTMLDivElement>) => {
    const target = pointer.target as HTMLElement;

    if (
      !canCreate ||
      pointer.button !== 0 ||
      !pointer.currentTarget.contains(target) ||
      target.closest('.frog-calendar__event, .frog-calendar__more-chip')
    ) {
      return;
    }

    if (overlay.current || popoverOpen()) return;

    const column = pointer.currentTarget;
    const press = {
      clientX: pointer.clientX,
      clientY: pointer.clientY,
      pointerId: pointer.pointerId,
    };

    if (pointer.pointerType !== 'touch') {
      pointer.preventDefault();

      return startCreate(column, press, false);
    }

    const timer = window.setTimeout(() => {
      cleanup();
      column.addEventListener('touchmove', hold, { passive: false });
      window.addEventListener('pointerup', release);
      window.addEventListener('pointercancel', release);
      startCreate(column, press, true);
    }, LONG_PRESS_MS);

    const hold = (touch: TouchEvent) => touch.preventDefault();
    const release = () => {
      column.removeEventListener('touchmove', hold);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };

    const moved = (event: globalThis.PointerEvent) => {
      if (
        Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) >
        LONG_PRESS_TOLERANCE_PX
      ) {
        cleanup();
      }
    };

    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
    };

    window.addEventListener('pointermove', moved);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const beginResize = (
    event: T,
    resized: CalendarResizeEdge,
    press: { clientX: number; clientY: number; currentTarget: Element; pointerId: number },
  ) => {
    let last = press.clientY;
    const at = (clientY: number) =>
      resizeCalendarEvent({
        edge: resized,
        event,
        instant: new Date(instantAt(clientY)).toISOString(),
        snap: step(),
        timeZone,
      });

    const stop = () => {
      autoScroll?.end();
      redraw.current = null;
      setPreview(null);
      setEdge(null);
    };

    const draw = () => setPreview(at(last));

    redraw.current = draw;
    setEdge(resized);
    autoScroll?.begin({ x: press.clientX, y: press.clientY }, draw);

    trackGesture({
      dragging: true,
      element: press.currentTarget as HTMLElement,
      onCancel: stop,
      onDrag: (point) => {
        last = point.y;
        autoScroll?.move(point);
        draw();
      },
      onEnd: (point) => {
        const change = at(point.y);
        stop();
        resize(event, resized, resized === 'start' ? change.start : change.end, step());
      },
      press,
    });
  };

  return { beginCreate, beginResize, draft, edge, preview };
}
