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
 * The edge a resize handle sits on: `left` for a panel on the right of the page, `right` for one
 * on the left, or `inline-end` for the right edge, or the left one in a right-to-left page.
 */
export type ResizeHandleEdge = 'inline-end' | 'left' | 'right';

function physicalEdge(edge: ResizeHandleEdge, panel: HTMLElement | null): 'left' | 'right' {
  if (edge !== 'inline-end') return edge;

  const rtl = panel ? getComputedStyle(panel).direction === 'rtl' : false;

  return rtl ? 'left' : 'right';
}

/**
 * The handlers for a panel's resize handle on one of its edges (the left by default): drag with
 * the pointer, or press the arrow key that moves the edge outward to widen it and the other to
 * narrow it (with Shift for bigger steps). `onResize` gets every width; `onCommit` the final one,
 * to save it, and only when it changed, so a click on the edge leaves a saved width alone.
 */
export function useResizeHandle({
  clamp,
  edge = 'left',
  onCommit,
  onResize,
  panelRef,
  width,
}: {
  clamp: (width: number) => number;
  edge?: ResizeHandleEdge;
  onCommit: (width: number) => void;
  onResize: (width: number) => void;
  panelRef: RefObject<HTMLElement | null>;
  width: number;
}) {
  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;

    event.preventDefault();

    const handle = event.currentTarget;
    const panel = panelRef.current;
    const side = physicalEdge(edge, panel);
    const rect = panel?.getBoundingClientRect();
    const right = rect?.right ?? window.innerWidth;
    const left = rect?.left ?? 0;
    let next: number | undefined;

    handle.setPointerCapture(event.pointerId);

    const move = (moveEvent: PointerEvent) => {
      next = clamp(side === 'left' ? right - moveEvent.clientX : moveEvent.clientX - left);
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
    const outward = physicalEdge(edge, panelRef.current) === 'left' ? 'ArrowLeft' : 'ArrowRight';
    const inward = outward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
    const delta = event.key === outward ? step : event.key === inward ? -step : 0;

    if (!delta) return;

    event.preventDefault();

    const next = clamp(width + delta);

    if (next === width) return;

    onResize(next);
    onCommit(next);
  };

  return { onKeyDown, onPointerDown };
}
