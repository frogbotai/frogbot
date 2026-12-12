'use client';

import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from 'react';

/** The side panel's width bounds and default, in px. */
export const SIDE_PANEL_WIDTH = { default: 480, max: 960, min: 320 } as const;

export function clampSidePanelWidth(
  width: number,
  bounds: { max: number; min: number } = SIDE_PANEL_WIDTH,
): number {
  return Math.round(Math.min(bounds.max, Math.max(bounds.min, width)));
}

/**
 * The handlers for a panel's resize handle on its left edge: drag with the pointer, or press
 * ← and → (with Shift for bigger steps). `onResize` gets every width; `onCommit` the final one,
 * to save it, and only when a drag changed it, so a click on the edge leaves a saved width alone.
 */
export function useResizeHandle({
  clamp,
  onCommit,
  onResize,
  panelRef,
  width,
}: {
  clamp: (width: number) => number;
  onCommit: (width: number) => void;
  onResize: (width: number) => void;
  panelRef: RefObject<HTMLElement | null>;
  width: number;
}) {
  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;

    event.preventDefault();

    const handle = event.currentTarget;
    const right = panelRef.current?.getBoundingClientRect().right ?? window.innerWidth;
    let next: number | undefined;

    handle.setPointerCapture(event.pointerId);

    const move = (moveEvent: PointerEvent) => {
      next = clamp(right - moveEvent.clientX);
      onResize(next);
    };

    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (next !== undefined && next !== width) onCommit(next);
    };

    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? 48 : 16;
    const delta = event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0;

    if (!delta) return;

    event.preventDefault();

    const next = clamp(width + delta);

    onResize(next);
    onCommit(next);
  };

  return { onKeyDown, onPointerDown };
}
