/** Line heights and paddings, in px, that size a timed chip's text. */
export type ChipMetricsConstants = {
  fieldLine: number;
  marginBottom: number;
  minHeight: number;
  padBottom: number;
  padTop: number;
  timeLine: number;
  timeMarginTop: number;
  titleLine: number;
};

/** How much text a timed chip can show. */
export type ChipMetrics = {
  /** One row, `Title · 9a`, when there is no room for a time line or the chip is narrow. */
  compact: boolean;
  /** The drawn height: the chip's height less its bottom margin, never under the minimum. */
  drawnPx: number;
  /** Whole field rows that fit under a one-line title and the time line. */
  fieldRows: number;
  /** Title lines that fit above the time line. */
  lines: number;
  textSpace: number;
};

/** FrogBot's chip: a 13 px title on 16 px lines, a 12 px time on a 14 px line, 18 px minimum. */
export const CHIP_METRICS: ChipMetricsConstants = {
  fieldLine: 16,
  marginBottom: 2,
  minHeight: 18,
  padBottom: 2,
  padTop: 2,
  timeLine: 14,
  timeMarginTop: 2,
  titleLine: 16,
};

/** Below this width a chip is compact whatever its height. */
export const COMPACT_WIDTH_PX = 48;

/**
 * What a timed chip of `heightPx` can show, written from the saas-views logic-specs §2 (short
 * events: drawn height, title lines, compact mode) with FrogBot's own metrics and one more tier for
 * card fields. Pass the chip's clear height, the space before the next chip drawn over it, so a
 * chip under a cascade sizes its text to what stays visible.
 */
export function chipMetrics(
  heightPx: number,
  { metrics = CHIP_METRICS, widthPx }: { metrics?: ChipMetricsConstants; widthPx?: number } = {},
): ChipMetrics {
  const drawnPx = Math.max(heightPx - metrics.marginBottom, metrics.minHeight);
  const textSpace =
    heightPx - metrics.padTop - metrics.padBottom - metrics.timeLine - metrics.marginBottom;

  const short = textSpace < metrics.timeLine + metrics.timeMarginTop;
  const narrow = widthPx !== undefined && widthPx < COMPACT_WIDTH_PX;
  const compact = short || narrow;

  return {
    compact,
    drawnPx,
    fieldRows: compact
      ? 0
      : Math.max(0, Math.floor((textSpace - metrics.titleLine) / metrics.fieldLine)),
    lines: Math.max(1, Math.floor(textSpace / metrics.titleLine)),
    textSpace,
  };
}

/** The shortest time a chip takes up on screen, in minutes, so short events collide at drawn size. */
export function minChipMinutes(hourPx: number, metrics: ChipMetricsConstants = CHIP_METRICS) {
  return ((metrics.minHeight - metrics.marginBottom) / hourPx) * 60;
}
