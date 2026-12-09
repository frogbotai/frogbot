/** The band column's default, narrowest and widest widths, in px (312). */
export const BAND_WIDTH = { default: 200, max: 480, min: 160 } as const;

/** A band column width clamped to 160–480px. */
export function clampBandWidth(width: number): number {
  return Math.round(Math.min(BAND_WIDTH.max, Math.max(BAND_WIDTH.min, width)));
}
