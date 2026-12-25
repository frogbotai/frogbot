import { dateOnlyValue, shiftKey } from '../calendar/core/index.js';
import {
  localNoon,
  type TimelineDateOnly,
  type TimelineMode,
  type TimelineRange,
  todayKey,
} from './core.js';

/**
 * How many days a click on an empty track creates, per mode: Asana's lengths at week, month and
 * quarter, and one readable day at day (310). Snap is whole days at every mode.
 */
export const CREATE_DAYS: Record<TimelineMode, number> = { day: 1, month: 5, quarter: 15, week: 5 };

/** A new record's dates, as the values to save in its start and end fields. */
export type TimelineCreateRange = { end: string; start: string };

function dayValue(key: string, dateOnly: boolean | undefined, timeZone: string): string {
  return dateOnly ? dateOnlyValue(key) : localNoon(key, timeZone);
}

/**
 * The days a create covers, as indexes into the range: from `from` to `to` in either order, or,
 * for a click (`to` undefined), the mode's default length from `from`, which may run past the
 * range's end.
 */
export function createSpan(
  from: number,
  to: number | undefined,
  mode: TimelineMode,
): { first: number; last: number } {
  if (to === undefined) {
    return { first: from, last: from + CREATE_DAYS[mode] - 1 };
  }

  return { first: Math.min(from, to), last: Math.max(from, to) };
}

/**
 * The day a record made with New starts and ends on, as an index into the range: today when it is
 * in view, else the middle day shown (DR-170).
 */
export function newRecordDay(range: TimelineRange, now = Date.now()): number {
  const today = range.days.indexOf(todayKey(range.timeZone, now));

  return today === -1 ? Math.floor(range.days.length / 2) : today;
}

/**
 * The start and end to save for a span of the range's days, at noon: 12:00 UTC for a date-only
 * field, as every date-only value is stored, and local noon in the timeline's zone otherwise, as
 * a resize fills a missing date. A one-day span gives both dates the same day.
 */
export function createTimelineRange(
  span: { first: number; last: number },
  range: TimelineRange,
  dateOnly: TimelineDateOnly = {},
): TimelineCreateRange {
  const origin = range.days[0];

  return {
    end: dayValue(shiftKey(origin, span.last), dateOnly.end, range.timeZone),
    start: dayValue(shiftKey(origin, span.first), dateOnly.start, range.timeZone),
  };
}

const spanFormats = new Map<string, Intl.DateTimeFormat>();

/** A day key as "Dec 9" in `locale`. */
export function formatDayKey(key: string, locale = 'en-US'): string {
  let format = spanFormats.get(locale);

  if (!format) {
    format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    spanFormats.set(locale, format);
  }

  return format.format(new Date(`${key}T12:00:00Z`));
}

/** A span of the range's days as "Dec 9 – Dec 13", or "Dec 9" for one day. */
export function formatSpan(
  span: { first: number; last: number },
  range: TimelineRange,
  locale?: string,
): string {
  const first = formatDayKey(shiftKey(range.days[0], span.first), locale);

  return span.last === span.first
    ? first
    : `${first} – ${formatDayKey(shiftKey(range.days[0], span.last), locale)}`;
}
