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
import { trackGesture, useSnapKeys } from './useGesture.js';

const LONG_PRESS_MS = 400;
const LONG_PRESS_TOLERANCE_PX = 6;

/** A range drawn on the grid that is not a record yet, or a record's new place while moving. */
export type CalendarDraft = { end: number; start: number };

/**
 * Create and resize in one day column (112–114): a drag draws a snapped draft, a click creates
 * `defaultDuration` minutes, a long-press starts a create on touch, and a resize previews its new
 * edge. Alt snaps to 5 minutes and Shift to 60, read again as the keys change.
 */
export function useColumnGestures<T extends CalendarEvent>({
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

    trackGesture({
      dragging: longPress,
      element: column,
      onCancel: () => {
        redraw.current = null;
        setDraft(null);
      },
      onDrag: (point) => {
        last = point.y;
        draw();
      },
      onEnd: (point, dragged) => {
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

    if (overlay.current) return;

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
      window.addEventListener('pointerup', release, { once: true });
      window.addEventListener('pointercancel', release, { once: true });
      startCreate(column, press, true);
    }, LONG_PRESS_MS);

    const hold = (touch: TouchEvent) => touch.preventDefault();
    const release = () => column.removeEventListener('touchmove', hold);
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

  const beginResize = (event: T, resized: CalendarResizeEdge) => {
    let last: number | null = null;
    const at = (clientY: number) =>
      resizeCalendarEvent({
        edge: resized,
        event,
        instant: new Date(instantAt(clientY)).toISOString(),
        snap: step(),
        timeZone,
      });

    const draw = () => {
      if (last !== null) setPreview(at(last));
    };

    const stop = () => {
      redraw.current = null;
      setPreview(null);
      setEdge(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', cancel, true);
      window.removeEventListener('blur', stop);
    };

    const move = (moved: globalThis.PointerEvent) => {
      last = moved.clientY;
      draw();
    };

    const finish = (released: globalThis.PointerEvent) => {
      const change = at(released.clientY);
      stop();
      resize(event, resized, resized === 'start' ? change.start : change.end, step());
    };

    const cancel = (keyboard: KeyboardEvent) => {
      if (keyboard.key !== 'Escape') return;
      keyboard.stopPropagation();
      stop();
    };

    redraw.current = draw;
    setEdge(resized);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', cancel, true);
    window.addEventListener('blur', stop);
  };

  return { beginCreate, beginResize, draft, edge, preview };
}
