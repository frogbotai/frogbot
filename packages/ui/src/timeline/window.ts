import { LABEL_GAP } from './labels.js';
import { BAR_HEIGHT, ROW_HEIGHT, TRACK_PADDING } from './trackGeometry.js';

/**
 * The part of the timeline's scroll box on screen, in px of its content, and the band column's
 * width as drawn, which covers the left of it. Zero sizes mean unmeasured.
 */
export type TimelineViewport = {
  height: number;
  label: number;
  left: number;
  top: number;
  width: number;
};

/** Rows this far above and below the screen stay drawn, in px: two rows (313). */
export const ROW_OVERSCAN = 64;

/** Bars this share of the visible track's width to the left and right of it stay drawn (313). */
export const COLUMN_OVERSCAN = 0.1;

/** How finely a scroll position is tracked, in px: a scroll inside one step draws nothing new. */
export const SCROLL_STEP = 50;

/** A scroll position rounded down to `SCROLL_STEP`, so the window changes only every few frames. */
export function stepScroll(value: number): number {
  return Math.max(0, Math.floor(value / SCROLL_STEP) * SCROLL_STEP);
}

/**
 * The span of content worth drawing: rows within `ROW_OVERSCAN` px above and below the screen, and
 * bars within a tenth of the visible track's width on either side of it, which starts at the scroll position because
 * the sticky band column covers what has scrolled past. Undefined until the box is measured, which
 * draws everything.
 */
export function visibleWindow(viewport: TimelineViewport) {
  if (viewport.height <= 0 || viewport.width <= 0) return undefined;

  const margin = Math.max(0, viewport.width - viewport.label) * COLUMN_OVERSCAN;

  return {
    bottom: viewport.top + viewport.height + ROW_OVERSCAN + SCROLL_STEP,
    left: viewport.left - margin,
    right: viewport.left + viewport.width - viewport.label + margin + SCROLL_STEP,
    top: viewport.top - ROW_OVERSCAN,
  };
}

export type TimelineWindow = NonNullable<ReturnType<typeof visibleWindow>>;

/**
 * Whether a bar is worth drawing: its row overlaps the window's rows, and the bar with its label
 * overlaps the window's columns. `top` is the row's top in the scroll box, `left` and `right` are
 * track px.
 */
export function isInWindow(
  window: TimelineWindow | undefined,
  bar: { bottom: number; left: number; right: number; top: number },
): boolean {
  if (!window) return true;

  return (
    bar.bottom >= window.top &&
    bar.top <= window.bottom &&
    bar.right >= window.left &&
    bar.left <= window.right
  );
}

/** Whether a laid-out bar, with its outside label, is in the window; `top` is its band's track top. */
export function isBarInWindow(
  window: TimelineWindow | undefined,
  bar: { labelRoom: number; left: number; outside?: boolean; row: number; width: number },
  top: number,
): boolean {
  const rowTop = top + TRACK_PADDING + bar.row * ROW_HEIGHT;
  const label = bar.outside && bar.labelRoom > 0 ? LABEL_GAP + bar.labelRoom : 0;

  return isInWindow(window, {
    bottom: rowTop + BAR_HEIGHT,
    left: bar.left,
    right: bar.left + bar.width + label,
    top: rowTop,
  });
}
