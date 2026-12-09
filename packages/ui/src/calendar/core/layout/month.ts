/** The px a month cell spends on its date header, its bottom padding, and each item row. */
export type MonthSlotMetrics = { bottomPad: number; dateHeader: number; pitch: number };

/** FrogBot's month cell: a 22 px date header, 4 px at the bottom, a 22 px pitch (20 px chips). */
export const MONTH_SLOT_METRICS: MonthSlotMetrics = { bottomPad: 4, dateHeader: 22, pitch: 22 };

/**
 * How many item rows fit a month cell of `cellPx`, never fewer than one, from logic-specs §4
 * (month cell slot count) with FrogBot's metrics. The last row turns into "+N more" on a day
 * that overflows (`layoutWeekRow`).
 */
export function monthSlots(cellPx: number, metrics: MonthSlotMetrics = MONTH_SLOT_METRICS): number {
  return Math.max(1, Math.floor((cellPx - metrics.dateHeader - metrics.bottomPad) / metrics.pitch));
}
