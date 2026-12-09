/** The hour height's bounds and zoom step in px, and its default (logic-specs §5, FrogBot spec). */
export const HOUR_PX = { default: 48, max: 160, min: 24, step: 8 } as const;

/** Working hours in the display zone, as hours of the day: `{ start: 9, end: 17.5 }`. */
export type WorkHours = { end: number; start: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A configured `hourHeight` inside 24–160 px; anything else falls back to the default. */
export function clampHourHeight(hourHeight: number | undefined): number {
  return Number.isFinite(hourHeight)
    ? clamp(hourHeight as number, HOUR_PX.min, HOUR_PX.max)
    : HOUR_PX.default;
}

/**
 * The px of one hour: the view's starting height plus the user's zoom steps, grown so 24 hours fill
 * a tall grid, inside 24–160 px. Fit-to-screen wins over zooming out, so no step is ever dead.
 */
export function hourPx({
  availableHeight,
  hourHeight = HOUR_PX.default,
  zoom = 0,
}: {
  availableHeight: number;
  hourHeight?: number;
  zoom?: number;
}): number {
  return clamp(
    Math.max(clampHourHeight(hourHeight) + HOUR_PX.step * zoom, availableHeight / 24),
    HOUR_PX.min,
    HOUR_PX.max,
  );
}

/**
 * The next zoom step in `direction` that changes the hour height, or `zoom` itself at a bound, so
 * the first key press on a tall grid already grows the hours. `0` resets to the view's height.
 */
export function stepZoom(
  zoom: number,
  direction: -1 | 0 | 1,
  options: { availableHeight: number; hourHeight?: number },
): number {
  if (direction === 0) return 0;

  const current = hourPx({ ...options, zoom });
  const limit = (HOUR_PX.max - HOUR_PX.min) / HOUR_PX.step;

  for (let next = zoom + direction; Math.abs(next) <= limit * 2; next += direction) {
    const px = hourPx({ ...options, zoom: next });

    if (px !== current) return next;

    if (px === HOUR_PX.min || px === HOUR_PX.max) break;
  }

  return zoom;
}

/**
 * Where the week and day grid opens, in px from midnight: a third of the view above now when
 * today is shown; otherwise half an hour above the earlier of the first timed event and the start
 * of work (8 AM without `workHours`). Clamped to the scrollable range.
 */
export function initialScrollTop({
  firstEventMinutes,
  hourPx: hour,
  nowMinutes,
  visibleHeight,
  workStart = 8,
}: {
  /** The earliest timed start in the range, in minutes since its day's midnight. */
  firstEventMinutes?: number;
  hourPx: number;
  /** Minutes since midnight when today is in the range, else `null` or left out. */
  nowMinutes?: number | null;
  visibleHeight: number;
  workStart?: number;
}): number {
  const y = (minutes: number) => (minutes / 60) * hour;
  const work = workStart * 60;
  const target =
    nowMinutes === null || nowMinutes === undefined
      ? y(firstEventMinutes !== undefined && firstEventMinutes < work ? firstEventMinutes : work) -
        hour / 2
      : y(nowMinutes) - visibleHeight / 3;

  return clamp(target, 0, Math.max(0, hour * 24 - visibleHeight));
}

/** Whether an hour label sits within 15 minutes of now, so the now pill replaces it. */
export function isNearNow(hour: number, nowMinutes: number | null): boolean {
  return nowMinutes !== null && Math.abs(hour * 60 - nowMinutes) <= 15;
}
