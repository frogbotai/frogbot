import type { TimelineScale } from './core.js';

/** Space between bars in a row, in px: each bar starts 2px into its day and ends 2px early. */
export const BAR_GAP = 4;

/** Space between a bar and the label beside it, in px. */
export const LABEL_GAP = 6;

/** Space kept after a label, before the next bar or the track's end, in px. */
export const LABEL_PAD = 8;

/** The widest a label beside a bar gets before it ends in an ellipsis, in px. */
export const LABEL_CAP = 180;

/** A label with this much room or less isn't drawn; the hover card shows the title. */
export const LABEL_HIDE_AT = 28;

/** A bar this wide inside keeps its title inside, truncated, even when the title is longer. */
export const INSIDE_MIN = 48;

/** A bar's padding and borders, in px: the room its content doesn't get. */
export const BAR_INSET = 14;

/** The width a day-mode bar's done check takes, with its gap, in px. */
export const DONE_ICON_WIDTH = 18;

/** A one-day item narrower than this draws as a marker of this width, centred on its day. */
export const MARKER_WIDTH = 8;

/** Whether a title of `titlePx` moves out of a bar that is `barPx` wide. */
export function isLabelOutside(barPx: number, titlePx: number): boolean {
  const inside = barPx - BAR_INSET;

  return inside < titlePx && inside < INSIDE_MIN;
}

/**
 * The room a bar takes in its row, in px: the bar itself, or the bar and its label beside it when
 * the title doesn't fit inside, so a later bar can't start under the label.
 */
export function footprintPx(barPx: number, titlePx: number): number {
  if (!isLabelOutside(barPx, titlePx)) return barPx;

  return barPx + LABEL_GAP + Math.min(titlePx, LABEL_CAP) + LABEL_PAD;
}

/**
 * How wide a label beside a bar is drawn: the title, at most 180px, and never past the next bar or
 * the track's end. 0 when 28px or less remain, so a label is never drawn 0px wide.
 */
export function labelWidth(titlePx: number, freeRightPx: number, trackRightPx: number): number {
  const width = Math.min(titlePx, LABEL_CAP, freeRightPx, trackRightPx);

  return width <= LABEL_HIDE_AT ? 0 : width;
}

/**
 * The narrowest a bar is drawn: 24px by day and 20px by week, so a one-day chip fits its column,
 * and one day less the gap otherwise. A one-day item on a day narrower than 8px is an 8px marker.
 */
export function minBarWidth(mode: TimelineScale, dayWidth: number, days = 1): number {
  if (days === 1 && dayWidth < MARKER_WIDTH) return MARKER_WIDTH;
  if (mode === 'day') return 24;
  if (mode === 'week') return 20;

  return dayWidth - BAR_GAP;
}

const MEASURE_LIMIT = 2_000;
const measured = new Map<string, number>();
let context: OffscreenCanvasRenderingContext2D | null | undefined;

function getContext(): OffscreenCanvasRenderingContext2D | null {
  if (context === undefined) {
    context =
      typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d');
  }

  return context;
}

/**
 * A title's width in px at the bar font, measured once on a canvas and kept for the next 2,000
 * titles. Where there's no canvas, such as a test DOM, it estimates from the length.
 */
export function measureTitle(text: string, font: string): number {
  const key = `${font}\u0000${text}`;
  const cached = measured.get(key);

  if (cached !== undefined) {
    measured.delete(key);
    measured.set(key, cached);

    return cached;
  }

  const canvas = getContext();
  let width = text.length * 6.5;

  if (canvas) {
    canvas.font = font;
    width = canvas.measureText(text).width;
  }

  measured.set(key, width);

  if (measured.size > MEASURE_LIMIT) measured.delete(measured.keys().next().value as string);

  return width;
}
