'use client';

import { type RefObject, useEffect, useRef } from 'react';

/** How far down, in px, a released swipe closes the sheet. */
export const SHEET_CLOSE_DISTANCE = 120;

/** How fast, in px per ms, a released swipe closes the sheet whatever its distance. */
export const SHEET_CLOSE_SPEED = 0.5;

const SPRING_BACK_MS = 200;
const DRAG_SLOP = 6;

/** Whether a swipe released `distance` px down at `speed` px/ms closes the sheet. */
export function sheetSwipeCloses(distance: number, speed: number): boolean {
  return distance > SHEET_CLOSE_DISTANCE || (distance > 0 && speed > SHEET_CLOSE_SPEED);
}

type Drag = {
  dragging: boolean;
  lastAt: number;
  lastY: number;
  speed: number;
  startX: number;
  startY: number;
};

function inScrolled(target: Element, root: Element): boolean {
  for (let node: Element | null = target; node && node !== root; node = node.parentElement) {
    if (node.scrollTop > 0 && node.scrollHeight > node.clientHeight) return true;
  }

  return false;
}

/**
 * Swipe down to close the phone sheet: a mostly downward drag on its grab handle or header, or
 * on its body while neither the body nor anything scrolled inside it can scroll up. The sheet follows the finger with a transform, no React
 * state per frame. Released past 120 px or faster than 0.5 px/ms it calls `onClose`, which may
 * still ask about unsaved edits; otherwise, or when the panel stays open, it springs back in 200
 * ms. While the sheet is open the page behind it doesn't scroll.
 */
export function usePanelSheet({
  asideRef,
  bodyRef,
  enabled,
  onClose,
}: {
  asideRef: RefObject<HTMLElement | null>;
  bodyRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  onClose: () => void;
}): void {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!enabled) return;

    const root = document.documentElement;
    const overflow = root.style.overflow;

    root.style.overflow = 'hidden';

    return () => {
      root.style.overflow = overflow;
    };
  }, [enabled]);

  useEffect(() => {
    const aside = asideRef.current;
    if (!enabled || !aside) return;

    let drag: Drag | undefined;

    const fromHandle = (target: EventTarget | null) =>
      target instanceof Element &&
      Boolean(target.closest('.fb-record-panel__grabber, .fb-record-panel__header')) &&
      !target.closest('button, a, input, textarea, select, [role="menu"]');

    const fromBody = (target: EventTarget | null) => {
      const body = bodyRef.current;

      return (
        target instanceof Element &&
        Boolean(body?.contains(target)) &&
        (body?.scrollTop ?? 0) <= 0 &&
        !inScrolled(target, body!)
      );
    };

    const start = (x: number, y: number) => {
      const now = performance.now();

      drag = { dragging: false, lastAt: now, lastY: y, speed: 0, startX: x, startY: y };
    };

    const move = (x: number, y: number): boolean => {
      if (!drag) return false;
      const distance = y - drag.startY;

      if (!drag.dragging) {
        const sideways = Math.abs(x - drag.startX);

        if (distance < -DRAG_SLOP || (sideways > DRAG_SLOP && sideways >= Math.abs(distance))) {
          drag = undefined;

          return false;
        }

        if (distance < DRAG_SLOP) return false;
        drag.dragging = true;
        aside.dataset.dragging = '';
        aside.dataset.settled = '';
      }

      const now = performance.now();

      drag.speed = (y - drag.lastY) / Math.max(1, now - drag.lastAt);
      drag.lastAt = now;
      drag.lastY = y;
      aside.style.transform = `translateY(${Math.max(0, distance)}px)`;

      return true;
    };

    const springBack = () => {
      aside.style.transition = `transform ${SPRING_BACK_MS}ms ease-out`;
      aside.style.transform = '';

      aside.addEventListener(
        'transitionend',
        () => {
          aside.style.transition = '';
        },
        { once: true },
      );
    };

    const end = () => {
      const current = drag;

      drag = undefined;
      if (!current?.dragging) return;
      delete aside.dataset.dragging;

      if (!sheetSwipeCloses(current.lastY - current.startY, current.speed)) {
        springBack();

        return;
      }

      onCloseRef.current();

      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (aside.isConnected && aside.dataset.phase !== 'closing') springBack();
        }),
      );
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || event.button !== 0 || !fromHandle(event.target)) return;
      start(event.clientX, event.clientY);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') move(event.clientX, event.clientY);
    };

    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') end();
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      if (!fromHandle(event.target) && !fromBody(event.target)) return;
      start(event.touches[0].clientX, event.touches[0].clientY);
    };

    const onTouchMove = (event: TouchEvent) => {
      if (drag && move(event.touches[0].clientX, event.touches[0].clientY)) event.preventDefault();
    };

    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.target === aside && event.animationName !== 'fb-record-panel-sheet-out') {
        aside.dataset.settled = '';
      }
    };

    aside.addEventListener('animationend', onAnimationEnd);
    aside.addEventListener('animationcancel', onAnimationEnd);
    aside.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    aside.addEventListener('touchstart', onTouchStart, { passive: true });
    aside.addEventListener('touchmove', onTouchMove, { passive: false });
    aside.addEventListener('touchend', end);
    aside.addEventListener('touchcancel', end);

    return () => {
      aside.removeEventListener('animationend', onAnimationEnd);
      aside.removeEventListener('animationcancel', onAnimationEnd);
      aside.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      aside.removeEventListener('touchstart', onTouchStart);
      aside.removeEventListener('touchmove', onTouchMove);
      aside.removeEventListener('touchend', end);
      aside.removeEventListener('touchcancel', end);
      aside.style.transform = '';
      delete aside.dataset.dragging;
      delete aside.dataset.settled;
    };
  }, [asideRef, bodyRef, enabled]);
}
