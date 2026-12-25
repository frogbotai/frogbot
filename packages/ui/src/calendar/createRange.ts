import { dateOnlyValue, dayKey, snapWall, wallTimeToInstant } from './core/index.js';
import type { CalendarCreate, CalendarMoveOptions } from './useCalendar.js';

/**
 * What a picked time span, in ms, saves: date-only values are noon UTC of their day, and a
 * date-only end is the last day the span reaches, so one that stops at midnight ends the day before.
 */
export function toCalendarCreate(
  { end, start }: { end: number; start: number },
  {
    dateOnly,
    endDateOnly,
    timeZone,
  }: { dateOnly: boolean; endDateOnly: boolean; timeZone: string },
): CalendarCreate {
  const noon = (instant: number) => dateOnlyValue(dayKey(instant, timeZone));

  return {
    end: endDateOnly ? noon(Math.max(start, end - 1)) : new Date(end).toISOString(),
    start: dateOnly ? noon(start) : new Date(start).toISOString(),
  };
}

export function createCalendarRange(
  start: string,
  end: string,
  snap: number,
  timeZone = 'UTC',
  {
    dateOnly = false,
    endDateOnly = false,
  }: Pick<CalendarMoveOptions, 'dateOnly' | 'endDateOnly'> = {},
): CalendarCreate {
  const interval = snap * 60_000;
  const firstTime = snapWall(Date.parse(start), timeZone, snap);
  const secondTime = snapWall(Date.parse(end), timeZone, snap);
  const startTime = Math.min(firstTime, secondTime);
  const endTime = Math.max(firstTime, secondTime, startTime + interval);

  return toCalendarCreate({ end: endTime, start: startTime }, { dateOnly, endDateOnly, timeZone });
}

/**
 * The range a click on an empty month or all-day cell creates (113): the whole day, `00:00 → 00:00`
 * in the zone, or noon UTC for date-only values.
 */
export function createCalendarDay(
  day: string,
  timeZone = 'UTC',
  {
    dateOnly = false,
    endDateOnly = false,
  }: Pick<CalendarMoveOptions, 'dateOnly' | 'endDateOnly'> = {},
): CalendarCreate {
  const noon = dateOnlyValue(day);
  const start = new Date(wallTimeToInstant(day, 0, timeZone)).toISOString();
  const end = new Date(wallTimeToInstant(day, 1_440, timeZone)).toISOString();

  return { end: endDateOnly ? noon : end, start: dateOnly ? noon : start };
}
