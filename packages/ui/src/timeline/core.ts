import { TZDate } from '@date-fns/tz';
import { addDays, addMonths, format, startOfDay } from 'date-fns';

import { dayKey, parseCalendarDate } from '../calendar/core/index.js';
import { moveCalendarEvent } from '../calendar/useCalendar.js';

const DAY_MS = 86_400_000;

/** A timeline zoom level: how much time the track shows at once. */
export type TimelineMode = 'day' | 'month' | 'quarter' | 'week';

/** The modes a timeline offers when it's given none, small to large. */
export const TIMELINE_MODES: TimelineMode[] = ['day', 'week', 'month'];

/** Every timeline mode, small to large. */
export const TIMELINE_ZOOMS: TimelineMode[] = ['day', 'week', 'month', 'quarter'];

/** A length of time, in days or in months. */
export type TimelineLength = { days: number } | { months: number };

/**
 * Each mode's zoom: how long the track is, the narrowest a day gets in px (wider screens stretch
 * the days to fit), and how far ‹ and › move, half the track.
 */
export const MODE_SPEC: Record<
  TimelineMode,
  { length: TimelineLength; minDayWidth: number; step: TimelineLength }
> = {
  day: { length: { days: 21 }, minDayWidth: 40, step: { days: 7 } },
  month: { length: { months: 6 }, minDayWidth: 6, step: { months: 3 } },
  quarter: { length: { months: 12 }, minDayWidth: 3, step: { months: 6 } },
  week: { length: { days: 56 }, minDayWidth: 24, step: { days: 28 } },
};

/** A mode's track length: at day, a phone shows one week instead of three (314). */
export function modeLength(mode: TimelineMode, compact = false): TimelineLength {
  return compact && mode === 'day' ? { days: 7 } : MODE_SPEC[mode].length;
}

function addLength<D extends Date>(date: D, length: TimelineLength, sign: 1 | -1 = 1): D {
  return 'months' in length
    ? addMonths(date, sign * length.months)
    : addDays(date, sign * length.days);
}

/** The days a timeline shows, as `yyyy-MM-dd` keys in its zone, and the instants around them. */
export type TimelineRange = {
  days: string[];
  end: string;
  start: string;
  timeZone: string;
};

/** A record on the timeline. Either date may be missing, but not both. */
export type TimelineItem = {
  color?: string;
  end?: string;
  id: string;
  start?: string;
};

/** Which of an item's dates are date-only values, stored at 12:00 UTC and read on their UTC day. */
export type TimelineDateOnly = { end?: boolean; start?: boolean };

/** An item's first and last day, inclusive, as indexes into the range's days. */
export type TimelineSpan = { first: number; last: number };

export type TimelineBar<T extends TimelineItem = TimelineItem> = TimelineSpan & {
  /** The bar starts before the visible range. */
  clippedStart: boolean;
  /** The bar ends after the visible range. */
  clippedEnd: boolean;
  item: T;
  row: number;
};

export type TimelineEdge = 'end' | 'start';

export type TimelineChange<T extends TimelineItem = TimelineItem> = {
  end?: string;
  item: T;
  start?: string;
};

function keyOf(value: string, dateOnly: boolean | undefined, timeZone: string): string {
  return dayKey(value, dateOnly ? 'UTC' : timeZone);
}

/** Whole days from one `yyyy-MM-dd` key to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** A `yyyy-MM-dd` key moved by whole days. */
export function shiftKey(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The days a mode shows from `date`, its first visible day: 3 weeks, 8 weeks, 6 or 12 months. */
export function getTimelineRange({
  compact,
  date,
  mode,
  timeZone = 'UTC',
}: {
  /** A phone's shorter track, one week at day. */
  compact?: boolean;
  date: string;
  mode: TimelineMode;
  timeZone?: string;
}): TimelineRange {
  const start = startOfDay(parseCalendarDate(date, timeZone));
  const end = addLength(start, modeLength(mode, compact));
  const days: string[] = [];

  for (let day = start; day < end; day = addDays(day, 1)) days.push(format(day, 'yyyy-MM-dd'));

  return {
    days,
    end: new Date(end.getTime()).toISOString(),
    start: new Date(start.getTime()).toISOString(),
    timeZone,
  };
}

/** The first visible day, one step (half the track) before or after `date`. */
export function stepTimelineDate({
  date,
  direction,
  mode,
  timeZone = 'UTC',
}: {
  date: string;
  direction: 1 | -1;
  mode: TimelineMode;
  timeZone?: string;
}): string {
  return format(
    addLength(parseCalendarDate(date, timeZone), MODE_SPEC[mode].step, direction),
    'yyyy-MM-dd',
  );
}

/**
 * The first visible day that puts `center`, a `yyyy-MM-dd` key, in the middle of the track. Today
 * uses it, and so does a mode switch, with the old track's middle day.
 */
export function centerTimelineDate(center: string, mode: TimelineMode, compact = false): string {
  const length = modeLength(mode, compact);
  const day = new Date(`${center}T12:00:00Z`);

  if (!('months' in length)) {
    return new Date(day.getTime() - Math.floor(length.days / 2) * DAY_MS)
      .toISOString()
      .slice(0, 10);
  }

  const month = day.getUTCMonth() - length.months / 2;
  const lastDay = new Date(Date.UTC(day.getUTCFullYear(), month + 1, 0)).getUTCDate();

  return new Date(Date.UTC(day.getUTCFullYear(), month, Math.min(day.getUTCDate(), lastDay), 12))
    .toISOString()
    .slice(0, 10);
}

/** The day in the middle of a range, which a mode switch keeps in view. */
export function getRangeCenter(range: TimelineRange): string {
  return range.days[Math.floor(range.days.length / 2)] ?? range.days[0];
}

/** Today's `yyyy-MM-dd` key in a zone. */
export function todayKey(timeZone: string, now = Date.now()): string {
  return format(new TZDate(now, timeZone), 'yyyy-MM-dd');
}

const labelFormats = new Map<string, { long: Intl.DateTimeFormat; short: Intl.DateTimeFormat }>();

function getLabelFormats(locale: string) {
  let formats = labelFormats.get(locale);

  if (!formats) {
    const options = { day: 'numeric', month: 'short', timeZone: 'UTC' } as const;

    formats = {
      long: new Intl.DateTimeFormat(locale, { ...options, year: 'numeric' }),
      short: new Intl.DateTimeFormat(locale, options),
    };

    labelFormats.set(locale, formats);
  }

  return formats;
}

/**
 * The header label for a range, such as `Jun 14 – Jun 27, 2026`, in the given locale. `short` drops
 * the year and repeated month, `Jun 14 – 27`, for a phone's one-row header (314 rule 2).
 */
export function formatTimelineRange(range: TimelineRange, locale = 'en-US', short = false): string {
  const first = range.days[0];
  const last = range.days.at(-1) ?? first;

  if (short) {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).formatRange(new Date(`${first}T12:00:00Z`), new Date(`${last}T12:00:00Z`));
  }

  const formats = getLabelFormats(locale);
  const from = formats[first.slice(0, 4) === last.slice(0, 4) ? 'short' : 'long'];

  return `${from.format(new Date(`${first}T12:00:00Z`))} – ${formats.long.format(new Date(`${last}T12:00:00Z`))}`;
}

/**
 * An item's first and last day as `yyyy-MM-dd`. A record with one date is one day long on that
 * date. A timed end at midnight belongs to the day before, as in the calendar, with or without a
 * start.
 */
export function getItemDays(
  item: TimelineItem,
  timeZone: string,
  dateOnly: TimelineDateOnly = {},
): { first: string; last: string } | undefined {
  const start = item.start ? keyOf(item.start, dateOnly.start, timeZone) : undefined;
  const endValue =
    item.end && !dateOnly.end && (!item.start || Date.parse(item.end) > Date.parse(item.start))
      ? new Date(Date.parse(item.end) - 60_000).toISOString()
      : item.end;

  const end = endValue ? keyOf(endValue, dateOnly.end, timeZone) : undefined;
  const first = start ?? end;
  const last = end ?? start;

  if (!first || !last) return undefined;

  return last < first ? { first, last: first } : { first, last };
}

type ItemEnd = { date: Date; timed: boolean; timeZone: string };

/**
 * What a bar's hover card and its undo toast name: the first end, the last end when the item has
 * two dates, and how many days it is drawn on. A date-only end is its day from `getItemDays`, at
 * noon UTC; a timed end is its stored moment, read in `timeZone`.
 */
export function getItemEnds(
  item: Pick<TimelineItem, 'end' | 'start'>,
  timeZone: string,
  dateOnly: TimelineDateOnly = {},
): { days: number; first: ItemEnd; last?: ItemEnd } | undefined {
  const span = getItemDays({ ...item, id: '' }, timeZone, dateOnly);

  if (!span) return undefined;

  const end = (value: string | undefined, only: boolean | undefined, key: string): ItemEnd =>
    value && !only
      ? { date: new Date(value), timed: true, timeZone }
      : { date: new Date(`${key}T12:00:00Z`), timed: false, timeZone: 'UTC' };

  return {
    days: daysBetween(span.first, span.last) + 1,
    first: item.start
      ? end(item.start, dateOnly.start, span.first)
      : end(item.end, dateOnly.end, span.first),
    last: item.start && item.end ? end(item.end, dateOnly.end, span.last) : undefined,
  };
}

/** An item's days as offsets from the range's first day, which can run past either end. */
export function getItemSpan(
  item: TimelineItem,
  range: TimelineRange,
  dateOnly?: TimelineDateOnly,
): TimelineSpan | undefined {
  const days = getItemDays(item, range.timeZone, dateOnly);

  return (
    days && {
      first: daysBetween(range.days[0], days.first),
      last: daysBetween(range.days[0], days.last),
    }
  );
}

/** How `layoutTimelineBars` packs bars into rows. */
export type TimelineLayoutOptions<T extends TimelineItem> = {
  dateOnly?: TimelineDateOnly;
  /** The fewest days a bar takes in its row, so a bar drawn wider than its days can't cover the next. */
  minDays?: number;
  /** Stack bars in the order given, such as a configured sort, not by start date. */
  ordered?: boolean;
  /**
   * The days a bar takes in its row, given its visible length in days, such as room for a label
   * beside it. A later bar can only use the row after that.
   */
  reserve?: (item: T, days: number) => number;
};

/**
 * Places items on the range and packs each into the first row where it overlaps nothing. A bar
 * takes at least `minDays` days of its row, or what `reserve` asks for. Items pack by start date,
 * or in the order given when `ordered` is set.
 */
export function layoutTimelineBars<T extends TimelineItem>(
  items: T[],
  range: TimelineRange,
  { dateOnly = {}, minDays = 1, ordered = false, reserve }: TimelineLayoutOptions<T> = {},
): { bars: TimelineBar<T>[]; rows: number } {
  const origin = range.days[0];
  const count = range.days.length;
  const placed = items.flatMap((item) => {
    const days = getItemDays(item, range.timeZone, dateOnly);
    if (!days) return [];
    const first = daysBetween(origin, days.first);
    const last = daysBetween(origin, days.last);
    if (last < 0 || first >= count) return [];

    return [{ first, item, last }];
  });

  if (!ordered) placed.sort((a, b) => a.first - b.first || b.last - a.last);

  const rows: TimelineSpan[][] = [];
  const bars = placed.map(({ first, item, last }) => {
    const shown = { first: Math.max(0, first), last: Math.min(count - 1, last) };
    const taken = Math.max(minDays, reserve?.(item, shown.last - shown.first + 1) ?? 0);
    const span = { first: shown.first, last: Math.max(shown.last, shown.first + taken - 1) };
    let row = rows.findIndex((spans) =>
      spans.every((other) => other.last < span.first || other.first > span.last),
    );

    if (row === -1) row = rows.push([]) - 1;
    rows[row]?.push(span);

    return {
      clippedEnd: last >= count,
      clippedStart: first < 0,
      ...shown,
      item,
      row,
    };
  });

  return { bars, rows: rows.length };
}

/** The two weekdays shaded as the weekend: Saturday and Sunday, or Friday and Saturday when weeks start on Saturday. */
export function getWeekendDays(weekStartsOn: number = 0): [number, number] {
  return weekStartsOn === 6 ? [5, 6] : [6, 0];
}

/**
 * Where the now line sits, in days from the range's start: the current time of day within today
 * by day, and the middle of today's column otherwise. Undefined when today isn't in the range.
 */
export function getNowOffset({
  days,
  mode,
  now,
  timeZone,
}: {
  days: string[];
  mode: TimelineMode;
  now: number;
  timeZone: string;
}): number | undefined {
  const zoned = new TZDate(now, timeZone);
  const index = days.indexOf(format(zoned, 'yyyy-MM-dd'));

  if (index < 0) return undefined;
  if (mode !== 'day') return index + 0.5;

  return index + (zoned.getHours() * 60 + zoned.getMinutes()) / 1440;
}

/** The day index under a pointer, clamped to the track. */
export function getDayAt(clientX: number, track: { left: number; width: number }, days: number) {
  if (track.width <= 0 || days <= 0) return 0;
  const index = Math.floor(((clientX - track.left) / track.width) * days);

  return Math.min(days - 1, Math.max(0, index));
}

function shiftValue(value: string, days: number, dateOnly: boolean | undefined, timeZone: string) {
  const zone = dateOnly ? 'UTC' : timeZone;
  const from = dayKey(value, zone);

  return moveCalendarEvent(
    { id: '', start: value },
    { end: '', key: shiftKey(from, days), kind: 'day', start: '' },
    { dateOnly, from, timeZone: zone },
  ).start;
}

/** Moves a bar by whole days: every date it has moves, and a missing one stays missing. */
export function moveTimelineItem<T extends TimelineItem>(
  item: T,
  days: number,
  timeZone: string,
  dateOnly: TimelineDateOnly = {},
): TimelineChange<T> {
  return {
    end: item.end ? shiftValue(item.end, days, dateOnly.end, timeZone) : undefined,
    item,
    start: item.start ? shiftValue(item.start, days, dateOnly.start, timeZone) : undefined,
  };
}

/** Noon of a `yyyy-MM-dd` day in a zone, as an ISO instant. */
export function localNoon(key: string, timeZone: string): string {
  const [year, month, day] = key.split('-').map(Number);

  return new Date(new TZDate(year, month - 1, day, 12, timeZone).getTime()).toISOString();
}

function moveToDay(value: string, key: string, timeZone: string): string {
  return moveCalendarEvent(
    { id: '', start: value },
    { end: '', key, kind: 'day', start: '' },
    { from: dayKey(value, timeZone), timeZone },
  ).start;
}

/**
 * Drags one edge by whole days, stopping where the bar is one day long. A missing date is filled in
 * on the dropped day, so dragging a one-date record's free edge gives it a span: at the other
 * date's time of day when both are timed, and at noon otherwise or when that time would land the
 * bar's edge on another day.
 */
export function resizeTimelineItem<T extends TimelineItem>(
  item: T,
  edge: TimelineEdge,
  days: number,
  timeZone: string,
  dateOnly: TimelineDateOnly = {},
): TimelineChange<T> {
  const span = getItemDays(item, timeZone, dateOnly);
  const unchanged = { end: item.end, item, start: item.start };
  if (!span) return unchanged;
  const width = daysBetween(span.first, span.last);
  const steps = edge === 'start' ? Math.min(days, width) : Math.max(days, -width);
  const current = item[edge];

  if (!current) {
    if (steps === 0) return unchanged;
    const other = edge === 'start' ? 'end' : 'start';
    const key = shiftKey(edge === 'start' ? span.first : span.last, steps);
    if (dateOnly[edge]) return { ...unchanged, [edge]: `${key}T12:00:00.000Z` };
    const noon = { ...unchanged, [edge]: localNoon(key, timeZone) };
    const source = item[other];
    if (!source || dateOnly[other]) return noon;
    const kept = moveToDay(source, key, timeZone);
    const days = getItemDays({ ...item, [edge]: kept }, timeZone, dateOnly);

    return days?.[edge === 'start' ? 'first' : 'last'] === key
      ? { ...unchanged, [edge]: kept }
      : noon;
  }

  const value = shiftValue(current, steps, dateOnly[edge], timeZone);
  const start = edge === 'start' ? value : item.start;
  const end = edge === 'end' ? value : item.end;
  const sameKind = Boolean(dateOnly.start) === Boolean(dateOnly.end);

  if (sameKind && start && end && Date.parse(end) < Date.parse(start)) {
    return edge === 'start' ? { end, item, start: end } : { end: start, item, start };
  }

  return { end, item, start };
}
