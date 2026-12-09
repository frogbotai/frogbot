/** The part of the timeline's scroll box on screen, in px of its content. Zero sizes mean unmeasured. */
export type TimelineViewport = { height: number; left: number; top: number; width: number };

/** Rows this far above and below the screen stay drawn, in px (313). */
export const ROW_OVERSCAN = 400;

/** How finely a scroll position is tracked, in px: a scroll inside one step draws nothing new. */
export const SCROLL_STEP = 100;

/** A scroll position rounded down to `SCROLL_STEP`, so the window changes only every few frames. */
export function stepScroll(value: number): number {
  return Math.max(0, Math.floor(value / SCROLL_STEP) * SCROLL_STEP);
}

/**
 * The span of content worth drawing: rows within `ROW_OVERSCAN` px above and below the screen, and
 * bars from one screen to the left to two screens to the right. Undefined until the box is
 * measured, which draws everything.
 */
export function visibleWindow(viewport: TimelineViewport, labelWidth: number) {
  if (viewport.height <= 0 || viewport.width <= 0) return undefined;

  const track = viewport.left - labelWidth;

  return {
    bottom: viewport.top + viewport.height + ROW_OVERSCAN + SCROLL_STEP,
    left: track - viewport.width,
    right: track + 2 * viewport.width + SCROLL_STEP,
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
