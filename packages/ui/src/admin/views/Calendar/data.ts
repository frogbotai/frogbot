import { TZDate } from '@date-fns/tz';
import type { CalendarMode } from 'frogbot';
import type { ColumnPreference } from 'payload';

import {
  dateOnlyValue,
  dayKey,
  parseCalendarDate,
  wallTimeToInstant,
} from '../../../calendar/core/index.js';
import { clampHourHeight } from '../../../calendar/core/layout/scroll.js';
import { type CalendarCreate, createCalendarRange } from '../../../calendar/useCalendar.js';

export type CalendarPreferenceValue = {
  /** Whether the week and day all-day row shows every row instead of its cap. */
  allDayExpanded?: boolean;
  columns?: ColumnPreference[];
  /** The mode last chosen. A calendar always opens on today, so it saves no date. */
  mode?: string;
  /** The user's zoom in 8 px steps, and the view `hourHeight` it was made against. */
  zoom?: { hourHeight: number; steps: number };
};

/** A calendar's modes when its view sets none. */
export const CALENDAR_MODES: CalendarMode[] = ['month', 'week', 'day'];

/**
 * Where the calendar draws a record with an `end` and no `start` (116 rule 8): one item on the day
 * the timeline gives it. A timed end is a chip at that time, a minute earlier at local midnight so
 * it stays on the day before. A date-only end fills its day: noon UTC on a date-only calendar,
 * else the day's local hours, so a timed start field doesn't draw it as a chip.
 */
export function endOnlyRange(
  end: string,
  {
    dateOnly = false,
    endDateOnly = false,
    timeZone,
  }: { dateOnly?: boolean; endDateOnly?: boolean; timeZone: string },
): { end: string; start: string } {
  const at = Date.parse(end);
  const day = endDateOnly ? dayKey(at, 'UTC') : dayKey(at - 60_000, timeZone);

  if (dateOnly) return { end: dateOnlyValue(day), start: dateOnlyValue(day) };

  if (endDateOnly) {
    return {
      end: new Date(wallTimeToInstant(day, 1_440, timeZone) - 60_000).toISOString(),
      start: new Date(wallTimeToInstant(day, 0, timeZone)).toISOString(),
    };
  }

  return { end, start: dayKey(at, timeZone) === day ? end : new Date(at - 60_000).toISOString() };
}

/**
 * What the toolbar's create button fills in on a calendar: the selected day at the next round hour,
 * one hour long, or just the day for a day-only field.
 */
export function calendarCreateRange({
  date,
  dateOnly,
  endDateOnly,
  now,
  timeZone,
}: {
  date: string;
  dateOnly?: boolean;
  endDateOnly?: boolean;
  now: number;
  timeZone: string;
}): CalendarCreate {
  const day = parseCalendarDate(date, timeZone);
  const hour = Math.min(new TZDate(now, timeZone).getHours() + 1, 23);
  const start = new TZDate(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0, 0, timeZone);

  return createCalendarRange(
    start.toISOString(),
    new Date(start.getTime() + 3_600_000).toISOString(),
    60,
    timeZone,
    { dateOnly, endDateOnly },
  );
}

const warned = new Set<string>();

function warnOnce(message: string) {
  if (warned.has(message)) return;

  warned.add(message);
  // eslint-disable-next-line no-console -- a config warning goes to the terminal
  console.warn(message);
}

/**
 * A view's `hourHeight` inside 24–160 px, and its `workHours` when they make sense, warning once
 * per server about a value it had to change or drop.
 */
export function sanitizeCalendarHours(
  prefix: string,
  { hourHeight, workHours }: { hourHeight?: number; workHours?: { end: number; start: number } },
): { hourHeight: number; workHours?: { end: number; start: number } } {
  const height = clampHourHeight(hourHeight);

  if (hourHeight !== undefined && height !== hourHeight) {
    warnOnce(`${prefix} hourHeight ${hourHeight} is outside 24–160 px; using ${height}.`);
  }

  const valid =
    workHours !== undefined &&
    workHours.start >= 0 &&
    workHours.end <= 24 &&
    workHours.start < workHours.end;

  if (workHours !== undefined && !valid) {
    warnOnce(`${prefix} workHours need 0 ≤ start < end ≤ 24; ignoring them.`);
  }

  return { hourHeight: height, workHours: valid ? workHours : undefined };
}

/**
 * The date a narrowed week draws from while a record is open or being created: the record's own
 * day when the days on screen don't hold it, so opening the panel never hides what it opened.
 */
export function anchoredDate({
  anchor,
  date,
  visible,
}: {
  anchor: string;
  date: string;
  visible: { end: string; start: string };
}): string {
  const at = Date.parse(anchor);

  return at >= Date.parse(visible.start) && at < Date.parse(visible.end) ? date : anchor;
}
