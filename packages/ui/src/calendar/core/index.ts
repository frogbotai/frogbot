import { TZDate, tzOffset } from '@date-fns/tz';
import {
  addDays,
  addMinutes,
  addMonths,
  differenceInCalendarDays,
  format,
  startOfDay,
} from 'date-fns';

export type CalendarMode = 'day' | 'month' | 'week';

export type CalendarRange = {
  end: string;
  start: string;
  timeZone: string;
};

export type CalendarEvent = {
  color?: string;
  /** The event is the open record: its chip gets `aria-current`. */
  current?: boolean;
  end?: string;
  id: string;
  start: string;
};

export type CalendarCellEvent<T extends CalendarEvent = CalendarEvent> = {
  cell: string;
  end: string;
  event: T;
  startsBeforeCell: boolean;
  start: string;
  endsAfterCell: boolean;
};

/** A calendar date in a zone: `yyyy-MM-dd` is that local day, anything else is an instant. */
export function parseCalendarDate(date: string, timeZone: string): TZDate {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);

  return day
    ? new TZDate(Number(day[1]), Number(day[2]) - 1, Number(day[3]), timeZone)
    : new TZDate(Date.parse(date), timeZone);
}

/** Below this calendar width, week draws as 3 days from the focused date (121). */
export const THREE_DAY_PX = 720;

/** Below this calendar width, month draws dots and a list of the picked day (121). */
export const COMPACT_MONTH_PX = 480;

/**
 * The days a mode shows at a calendar width, measured on the calendar's own box so a side panel
 * narrowing it counts: week is 7 days, or 3 from the focused date below 720 px; day is 1.
 */
export function shownDays(mode: CalendarMode, width: number | undefined): number {
  if (mode === 'day') return 1;

  if (mode === 'month') return 42;

  return width !== undefined && width < THREE_DAY_PX ? 3 : 7;
}

/** Whether month draws compact, with dots and the picked day's list, at a calendar width. */
export function isCompactMonth(width: number | undefined): boolean {
  return width !== undefined && width < COMPACT_MONTH_PX;
}

export function getVisibleRange({
  date,
  dateOnly = false,
  days,
  mode,
  timeZone = 'UTC',
  weekStartsOn = 0,
}: {
  date: string;
  /** Events are dates without a time, so the days are UTC midnights (`getFloatingRange`). */
  dateOnly?: boolean;
  /** Week only: fewer than 7 days start at `date` itself instead of the week's first day. */
  days?: number;
  mode: CalendarMode;
  timeZone?: string;
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
}): CalendarRange {
  const zonedDate = parseCalendarDate(date, timeZone);
  const focused = format(zonedDate, 'yyyy-MM-dd');
  const weekStart = (key: string) =>
    shiftKey(key, -((new Date(`${key}T00:00:00Z`).getUTCDay() - weekStartsOn + 7) % 7));

  const [first, count] =
    mode === 'month'
      ? [weekStart(`${focused.slice(0, 7)}-01`), 42]
      : mode === 'week' && days !== undefined && days < 7
        ? [focused, days]
        : mode === 'week'
          ? [weekStart(focused), 7]
          : [focused, 1];

  const midnight = (key: string) =>
    new TZDate(wallTimeToInstant(key, 0, timeZone), timeZone).toISOString();

  const range = { end: midnight(shiftKey(first, count)), start: midnight(first), timeZone };

  return dateOnly ? getFloatingRange(range) : range;
}

/** The date one page before or after `date`: a day, a week or a month, by mode. */
export function stepCalendarDate({
  date,
  days,
  direction,
  mode,
  timeZone = 'UTC',
}: {
  date: string;
  /** Week only: the days shown, so a 3-day week pages by 3. */
  days?: number;
  direction: 1 | -1;
  mode: CalendarMode;
  timeZone?: string;
}): string {
  const zoned = parseCalendarDate(date, timeZone);
  const next =
    mode === 'month'
      ? addMonths(zoned, direction)
      : addDays(zoned, direction * (mode === 'week' ? (days ?? 7) : 1));

  return new Date(next.getTime()).toISOString();
}

/** The calendar day of an instant in a time zone, as `yyyy-MM-dd`. */
export function dayKey(instant: Date | number | string, timeZone: string): string {
  return format(new TZDate(new Date(instant).getTime(), timeZone), 'yyyy-MM-dd');
}

/** How many days `to` is after `from`. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The day `days` after a day. */
export function shiftKey(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** What a date-only field stores for a day: 12:00 UTC. */
export function dateOnlyValue(key: string): string {
  return `${key}T12:00:00.000Z`;
}

/**
 * The same visible days as `range`, as UTC midnights. Date-only values are stored at 12:00 UTC
 * and belong to their UTC date in every zone, so they are placed on this range.
 */
export function getFloatingRange(range: CalendarRange): CalendarRange {
  return {
    end: `${dayKey(range.end, range.timeZone)}T00:00:00.000Z`,
    start: `${dayKey(range.start, range.timeZone)}T00:00:00.000Z`,
    timeZone: 'UTC',
  };
}

export function getRangeDays(range: CalendarRange, count: number): Date[] {
  const start = new TZDate(range.start, range.timeZone);

  return Array.from({ length: count }, (_, index) => addDays(start, index));
}

export function expandToCells<T extends CalendarEvent>(
  events: T[],
  range: CalendarRange,
): CalendarCellEvent<T>[] {
  const rangeStart = new TZDate(range.start, range.timeZone);
  const rangeEnd = new TZDate(range.end, range.timeZone);
  const cells: CalendarCellEvent<T>[] = [];

  for (const event of events) {
    const eventStart = new TZDate(event.start, range.timeZone);
    const eventEnd = new TZDate(event.end ?? event.start, range.timeZone);
    const clippedStart = new TZDate(
      Math.max(eventStart.getTime(), rangeStart.getTime()),
      range.timeZone,
    );

    const clippedEnd = new TZDate(Math.min(eventEnd.getTime(), rangeEnd.getTime()), range.timeZone);

    const hasLength = eventEnd.getTime() > eventStart.getTime();
    const endsBeforeRange = hasLength ? clippedEnd <= rangeStart : clippedEnd < rangeStart;

    if (endsBeforeRange || clippedStart >= rangeEnd || clippedEnd < clippedStart) continue;

    const firstDay = startOfDay(clippedStart);
    const lastInstant =
      clippedEnd.getTime() > clippedStart.getTime() ? addMinutes(clippedEnd, -1) : clippedEnd;

    const dayCount = differenceInCalendarDays(startOfDay(lastInstant), firstDay);

    for (let offset = 0; offset <= dayCount; offset++) {
      const dayStart = addDays(firstDay, offset);
      const dayEnd = addDays(dayStart, 1);

      cells.push({
        cell: format(dayStart, 'yyyy-MM-dd'),
        end: new Date(Math.min(clippedEnd.getTime(), dayEnd.getTime())).toISOString(),
        endsAfterCell: eventEnd.getTime() > dayEnd.getTime(),
        event,
        start: new Date(Math.max(clippedStart.getTime(), dayStart.getTime())).toISOString(),
        startsBeforeCell: eventStart.getTime() < dayStart.getTime(),
      });
    }
  }

  return cells;
}

/**
 * Each event's inclusive span of days, as day indexes from the range's first day (negative before
 * it), on its real dates: what `packRows` packs so a bar keeps its row across weeks.
 */
export function toDayItems<T extends CalendarEvent>(
  events: T[],
  range: CalendarRange,
): { event: T; first: number; id: string; last: number }[] {
  const rangeStart = startOfDay(new TZDate(range.start, range.timeZone));

  return events.map((event) => {
    const start = new TZDate(event.start, range.timeZone);
    const end = new TZDate(event.end ?? event.start, range.timeZone);
    const lastInstant = end.getTime() > start.getTime() ? addMinutes(end, -1) : start;

    return {
      event,
      first: differenceInCalendarDays(startOfDay(start), rangeStart),
      id: event.id,
      last: differenceInCalendarDays(startOfDay(lastInstant), rangeStart),
    };
  });
}

const MINUTES_PER_DAY = 1_440;
const DAY_MS = 86_400_000;

/**
 * The instant of a wall-clock time on a day in a zone (§13 rule 5). A time in a daylight-saving
 * gap moves forward by the gap (02:30 → 03:30 in New York on 8 March), a repeated time takes its
 * first occurrence (01:30 EDT on 1 November), and 1440 minutes is the next midnight.
 */
export function wallTimeToInstant(day: string, minutes: number, timeZone: string): number {
  const [year, month, date] = day.split('-').map(Number);
  const wall = Date.UTC(year, month - 1, date, 0, 0, 0, Math.round(minutes * 60_000));
  const before = tzOffset(timeZone, new Date(wall - DAY_MS));
  const after = tzOffset(timeZone, new Date(wall + DAY_MS));
  const early = wall - before * 60_000;
  const late = wall - after * 60_000;
  const earlyFits = tzOffset(timeZone, new Date(early)) === before;
  const lateFits = tzOffset(timeZone, new Date(late)) === after;

  if (earlyFits && lateFits) return Math.min(early, late);

  if (lateFits && !earlyFits) return late;

  return early;
}

/** Minutes since the wall-clock midnight of an instant's own day in a zone, seconds included. */
export function wallMinutes(instant: number, timeZone: string): number {
  const zoned = new TZDate(instant, timeZone);

  return zoned.getHours() * 60 + zoned.getMinutes() + zoned.getSeconds() / 60;
}

/** Wall minutes rounded to the nearest step, halves up (§6). */
export function snapMinutes(minutes: number, step: number): number {
  return Math.floor(minutes / step + 0.5) * step;
}

/**
 * An instant snapped to the nearest step of the display zone's wall clock (§6): 10:07 → 10:00 and
 * 10:07:30 → 10:15 at 15, 23:53 → the next midnight, a half-hour zone still snaps to its own :00.
 * It moves by real time when that lands on a step, so 01:20 EST stays EST on the fall-back day.
 */
export function snapWall(instant: number, timeZone: string, step: number): number {
  if (!Number.isInteger(step) || step <= 0) {
    throw new RangeError('step must be a positive whole number of minutes');
  }

  const wall = wallMinutes(instant, timeZone);
  const minutes = snapMinutes(wall, step);
  const near = instant + Math.round((minutes - wall) * 60_000);

  if (snapMinutes(wallMinutes(near, timeZone), step) === wallMinutes(near, timeZone)) return near;

  return wallTimeToInstant(dayKey(instant, timeZone), minutes, timeZone);
}

/**
 * Where a piece of an event sits in a day column, in wall minutes from 0 to 1440 (§13 rule 4):
 * a piece that ends at the next midnight ends at 1440, and on a fall-back day a piece whose wall
 * end isn't after its wall start keeps its real length, so both 01:30s draw at 90 and overlap.
 */
export function segmentMinutes(
  start: number,
  end: number,
  day: string,
  timeZone: string,
): { bottom: number; top: number } {
  const dayStart = wallTimeToInstant(day, 0, timeZone);
  const dayEnd = wallTimeToInstant(day, MINUTES_PER_DAY, timeZone);
  const from = Math.max(start, dayStart);
  const to = Math.min(end, dayEnd);
  const minuteOf = (instant: number) =>
    instant >= dayEnd ? MINUTES_PER_DAY : Math.max(0, Math.floor(wallMinutes(instant, timeZone)));

  const top = minuteOf(from);
  const wallBottom = minuteOf(to);
  const bottom =
    wallBottom > top ? wallBottom : Math.min(MINUTES_PER_DAY, top + (to - from) / 60_000);

  return { bottom, top };
}

/**
 * Whether an event belongs in the all-day row (§13 rule 3): every date-only value; a timed one of
 * 25 h less a minute or more, or of 23 h less a minute that reaches the next day (a short
 * daylight-saving day); or one that starts at midnight and lasts its whole day less a minute.
 */
export function classifyEvent(
  event: Pick<CalendarEvent, 'end' | 'start'>,
  { dateOnly = false, timeZone = 'UTC' }: { dateOnly?: boolean; timeZone?: string } = {},
): 'allDay' | 'timed' {
  if (dateOnly) return 'allDay';

  const start = Date.parse(event.start);
  const end = Date.parse(event.end ?? event.start);
  const minutes = (end - start) / 60_000;
  const nextDay = addDays(new TZDate(start, timeZone), 1).getTime();
  const multiDay = minutes >= 25 * 60 - 1 || (minutes >= 23 * 60 - 1 && end + 60_000 >= nextDay);
  const day = dayKey(start, timeZone);
  const dayLength =
    (wallTimeToInstant(day, MINUTES_PER_DAY, timeZone) - wallTimeToInstant(day, 0, timeZone)) /
    60_000;

  const allDayLike = start === wallTimeToInstant(day, 0, timeZone) && minutes >= dayLength - 1;

  return multiDay || allDayLike ? 'allDay' : 'timed';
}

/**
 * The display zone's short name over the visible days, from each day's start and the last day's
 * end, such as `EST`,
 * `GMT+1`, or `EDT → EST` on a week the clocks change; `long` gives the full name for a tooltip.
 */
export function zoneLabel(
  days: string[],
  timeZone: string,
  { locale = 'en-US', style = 'short' }: { locale?: string; style?: 'long' | 'short' } = {},
): string {
  const format = new Intl.DateTimeFormat(locale, {
    timeZone,
    timeZoneName: style === 'long' ? 'long' : 'short',
  });

  const instants = days.map((day) => wallTimeToInstant(day, 0, timeZone));
  const last = days.at(-1);

  if (last) instants.push(wallTimeToInstant(last, MINUTES_PER_DAY, timeZone) - 1);

  const names = instants.map(
    (instant) =>
      format.formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value ?? timeZone,
  );

  return names.filter((name, index) => index === 0 || name !== names[index - 1]).join(' → ');
}
