import { DAY_ROW_PITCH } from './allDay.js';

/** The height of a month cell's date header, in px. */
export const MONTH_DATE_PX = 22;

const BOTTOM_PAD_PX = 4;

/**
 * How many item rows fit a month cell of `cellPx` under its date header, never fewer than one,
 * from logic-specs §4 (month cell slot count). The last row turns into "+N more" on a day that
 * overflows (`layoutWeekRow`).
 */
export function monthSlots(cellPx: number): number {
  return Math.max(1, Math.floor((cellPx - MONTH_DATE_PX - BOTTOM_PAD_PX) / DAY_ROW_PITCH));
}
