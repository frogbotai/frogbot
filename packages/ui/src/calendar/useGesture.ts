'use client';

import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

import { isDrag, type SnapKeys } from './core/gesture.js';

export type GesturePoint = { x: number; y: number };

/**
 * The snap keys held right now, read again on every key and pointer move, and cleared when the
 * window loses focus, so a drag picks up Alt (5 minutes) and Shift (60) as they change.
 */
export function useSnapKeys(onChange?: () => void): RefObject<SnapKeys> {
  const keys = useRef<SnapKeys>({ alt: false, shift: false });
  const changed = useRef(onChange);
  changed.current = onChange;

  useEffect(() => {
    const read = (event: KeyboardEvent | PointerEvent) => {
      const next = { alt: event.altKey, shift: event.shiftKey };

      if (next.alt === keys.current.alt && next.shift === keys.current.shift) return;

      keys.current = next;
      if (event instanceof KeyboardEvent) changed.current?.();
    };

    const clear = () => {
      keys.current = { alt: false, shift: false };
    };

    window.addEventListener('keydown', read, true);
    window.addEventListener('keyup', read, true);
    window.addEventListener('pointermove', read, true);
    window.addEventListener('blur', clear);

    return () => {
      window.removeEventListener('keydown', read, true);
      window.removeEventListener('keyup', read, true);
      window.removeEventListener('pointermove', read, true);
      window.removeEventListener('blur', clear);
    };
  }, []);

  return keys;
}

/**
 * Follows one press from `pointerdown` to its end (§7, §8.2): it becomes a drag once `startsDrag`
 * says so, and it is cancelled by Esc, the window losing focus, the tab hiding, a window resize,
 * `pointercancel`, or losing pointer capture without a release. `onEnd` gets whether it was a drag.
 * Only a drag captures the pointer, so a plain click still lands on what was pressed.
 */
export function trackGesture({
  dragging = false,
  element,
  onCancel,
  onDrag,
  onEnd,
  press,
  startsDrag = isDrag,
}: {
  /** Starts as a drag already, as a long-press does. */
  dragging?: boolean;
  element: HTMLElement;
  onCancel: () => void;
  onDrag: (point: GesturePoint) => void;
  onEnd: (point: GesturePoint, dragged: boolean) => void;
  press: { clientX: number; clientY: number; pointerId: number };
  /** Whether the press has moved far enough to be a drag. @default 4 px in any direction */
  startsDrag?: (from: GesturePoint, to: GesturePoint) => boolean;
}): () => void {
  const origin = { x: press.clientX, y: press.clientY };
  let dragged = dragging;
  let done = false;

  const capture = () => {
    try {
      element.setPointerCapture(press.pointerId);
    } catch {}
  };

  const stop = () => {
    done = true;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('blur', cancel);
    window.removeEventListener('resize', cancel);
    document.removeEventListener('visibilitychange', hidden);
    element.removeEventListener('lostpointercapture', lost);
  };

  const cancel = () => {
    if (done) return;
    stop();
    onCancel();
  };

  const move = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    const point = { x: event.clientX, y: event.clientY };

    if (!dragged) {
      if (!startsDrag(origin, point)) return;
      dragged = true;
      capture();
    }

    onDrag(point);
  };

  const up = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    stop();
    onEnd({ x: event.clientX, y: event.clientY }, dragged);
  };

  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  };

  const hidden = () => {
    if (document.visibilityState === 'hidden') cancel();
  };

  const lost = (event: PointerEvent) => {
    if (event.target !== element) return;

    queueMicrotask(() => {
      if (!done) cancel();
    });
  };

  if (dragging) capture();

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', key, true);
  window.addEventListener('blur', cancel);
  window.addEventListener('resize', cancel);
  document.addEventListener('visibilitychange', hidden);
  element.addEventListener('lostpointercapture', lost);

  return cancel;
}

/**
 * Cancels the chip drag in progress. dnd-kit's pointer sensors cancel on a window
 * `visibilitychange` but not on `blur`, so switching windows sends them that event (§8.2).
 */
export function cancelDrag() {
  window.dispatchEvent(new Event('visibilitychange'));
}

/** Whether a calendar "+N" popover is open: a press on empty grid then only closes it (113 rule 1). */
export function popoverOpen(): boolean {
  return (
    typeof document !== 'undefined' && document.querySelector('.frog-calendar__more-list') !== null
  );
}

/**
 * Whether a panel or "+N" popover was open when the current press began (113 rule 1). It is read
 * in a window capture listener, which runs before the panel's own outside-press handler closes it.
 */
export function useOpenAtPress(overlayOpen: boolean): () => boolean {
  const open = useRef(overlayOpen);
  const atPress = useRef(false);
  open.current = overlayOpen;

  useEffect(() => {
    const note = () => {
      atPress.current = open.current || popoverOpen();
    };

    window.addEventListener('pointerdown', note, true);

    return () => window.removeEventListener('pointerdown', note, true);
  }, []);

  return () => atPress.current;
}

/**
 * Click-to-create on an empty month or all-day cell (113): a click that lands on no chip, date or
 * "+N" creates. When a panel or popover was open at the press, the click only closes it.
 */
export function useCellCreate(overlayOpen: boolean, create: (() => void) | undefined) {
  const blocked = useRef(false);
  const openAtPress = useOpenAtPress(overlayOpen);

  if (!create) return {};

  return {
    onClick: (event: MouseEvent | { target: EventTarget | null }) => {
      const target = event.target as Element | null;
      if (blocked.current || target?.closest('button, .frog-calendar__event')) return;
      create();
    },
    onPointerDown: (event: { button: number }) => {
      blocked.current = openAtPress() || event.button !== 0;
    },
  };
}

/**
 * Follows the pointer through a dnd-kit drag. dnd-kit's `delta` also counts scrolling, so once the
 * grid auto-scrolls (§9) the real pointer is the only true position. `current` is null until the
 * pointer moves after `start`.
 */
export function useLivePointer() {
  const point = useRef<GesturePoint | null>(null);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => () => stopRef.current?.(), []);

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    point.current = null;
  };

  return {
    current: () => point.current,
    start: () => {
      stop();
      const mouse = (event: MouseEvent) => {
        point.current = { x: event.clientX, y: event.clientY };
      };

      const touch = (event: TouchEvent) => {
        const finger = event.touches[0];
        if (finger) point.current = { x: finger.clientX, y: finger.clientY };
      };

      window.addEventListener('mousemove', mouse, true);
      window.addEventListener('touchmove', touch, true);

      stopRef.current = () => {
        window.removeEventListener('mousemove', mouse, true);
        window.removeEventListener('touchmove', touch, true);
      };
    },
    stop,
  };
}
