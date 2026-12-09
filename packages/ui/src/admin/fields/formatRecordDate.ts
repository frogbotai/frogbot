import { TZDate } from '@date-fns/tz';
import { format, type Locale } from 'date-fns';

import { hourCycleFor, plainSpaces, type WeekDay } from '../../calendar/core/locale.js';

/** The parts of a date field that decide how its value reads. */
export type RecordDateField = {
  /** The field's path in the row, such as `schedule.startsAt` inside a group. */
  accessor?: string;
  admin?: { date?: { displayFormat?: string; pickerAppearance?: string } };
  name?: string;
  timezone?: unknown;
  type?: string;
};

/** Where and when the viewer reads a date, and the app's own date settings. */
export type RecordDateContext = {
  /** The admin language's date-fns locale, for patterns. date-fns' English when not loaded yet. */
  dateFNS?: Locale;
  /** Root `admin.dateFormat`, only when the app set it. */
  dateFormat?: string;
  locale: string;
  now: Date | number;
  /** The viewer's zone. The process zone when left out. */
  timeZone?: string;
};

/** A date as every view shows it. */
export type RecordDate = {
  dateTime: string;
  /** Days from today in the viewer's zone: `0` today, `1` tomorrow, `-1` yesterday. */
  days: number;
  overdue: boolean;
  text: string;
};

/** The app's date settings, as FrogBot stores them on the admin config. */
export type DateSettings = { dateFormat?: string; weekStartsOn?: WeekDay };

const STAMPS = new Set(['createdAt', 'updatedAt']);

const DAY = 86_400_000;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

type Kind = 'day' | 'dateTime' | 'month' | 'stamp' | 'time';

/**
 * The app's date settings from the admin config: `admin.dateFormat` only when the app set it
 * (Payload always fills a default), and `admin.weekStartsOn`.
 */
export function readDateSettings(admin: { custom?: unknown; dateFormat?: string }): DateSettings {
  const frogbot = (admin.custom as { frogbot?: Record<string, unknown> } | undefined)?.frogbot;
  const weekStartsOn = frogbot?.weekStartsOn;

  return {
    dateFormat: frogbot?.dateFormatSet === true ? admin.dateFormat : undefined,
    weekStartsOn: typeof weekStartsOn === 'number' ? (weekStartsOn as WeekDay) : undefined,
  };
}

/**
 * The zone a timezone date field was saved in, from its `<path>_tz` sibling, as Payload's
 * `DateCell` reads it. The path is the field's `accessor` (`schedule.startsAt`), else its name.
 */
export function savedTimeZone(field: RecordDateField, row: unknown): string | undefined {
  const path = field.accessor || field.name;

  if (!field.timezone || !path || typeof row !== 'object' || row === null) return undefined;

  const zone = `${path}_tz`
    .split('.')
    .reduce<unknown>(
      (parent, key) =>
        typeof parent === 'object' && parent !== null
          ? (parent as Record<string, unknown>)[key]
          : undefined,
      row,
    );

  return typeof zone === 'string' && zone ? zone : undefined;
}

const DAY_APPEARANCES = new Set([undefined, 'default', 'dayOnly']);

/**
 * A date field that picks a day with no time: `dayOnly`, `default` or no appearance, as Payload's
 * picker treats them. Payload stores the day at 12:00 UTC, so it reads as that day in UTC.
 */
export function isDayOnly(field: RecordDateField): boolean {
  return (
    field.type === 'date' &&
    !STAMPS.has(field.name ?? '') &&
    DAY_APPEARANCES.has(field.admin?.date?.pickerAppearance)
  );
}

/** A day-only (`isDayOnly`) or `monthOnly` date field: its values read in UTC. */
export function isDateOnly(field: RecordDateField): boolean {
  return (
    isDayOnly(field) ||
    (field.type === 'date' && field.admin?.date?.pickerAppearance === 'monthOnly')
  );
}

/** The date-fns pattern a field asks for: its own `displayFormat`, else the app's `dateFormat`. */
export function resolveDateFormat(
  field: RecordDateField,
  dateFormat: string | undefined,
): string | undefined {
  return field.admin?.date?.displayFormat || dateFormat || undefined;
}

function kindOf(field: RecordDateField): Kind {
  if (field.name && STAMPS.has(field.name)) return 'stamp';

  switch (field.admin?.date?.pickerAppearance) {
    case 'dayAndTime':
      return 'dateTime';
    case 'monthOnly':
      return 'month';
    case 'timeOnly':
      return 'time';
    default:
      return 'day';
  }
}

function toWall(value: unknown, timeZone: string | undefined): TZDate | undefined {
  if (typeof value === 'string') {
    const day = DATE_ONLY.exec(value);

    if (day) {
      const [year, month, date] = [Number(day[1]), Number(day[2]) - 1, Number(day[3])];

      return timeZone ? new TZDate(year, month, date, timeZone) : new TZDate(year, month, date);
    }

    if (!ISO_DATE.test(value)) return undefined;
  }

  if (!(value instanceof Date) && typeof value !== 'string' && typeof value !== 'number') {
    return undefined;
  }

  const time = new Date(value).getTime();

  return Number.isNaN(time) ? undefined : new TZDate(time, timeZone);
}

function asUTC(wall: Date): Date {
  return new Date(
    Date.UTC(
      wall.getFullYear(),
      wall.getMonth(),
      wall.getDate(),
      wall.getHours(),
      wall.getMinutes(),
    ),
  );
}

function dayIndex(wall: Date): number {
  return Date.UTC(wall.getFullYear(), wall.getMonth(), wall.getDate()) / DAY;
}

function capitalize(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

function shortDay(wall: Date, now: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    ...(wall.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(asUTC(wall));
}

function shortTime(wall: Date, locale: string): string {
  const hour12 = hourCycleFor(locale) === 'h12';

  return new Intl.DateTimeFormat(locale, {
    hour: hour12 ? 'numeric' : '2-digit',
    hourCycle: hour12 ? 'h12' : 'h23',
    timeZone: 'UTC',
    ...(hour12 && wall.getMinutes() === 0 ? {} : { minute: '2-digit' }),
  }).format(asUTC(wall));
}

function nearDay(days: number, locale: string): string | undefined {
  if (Math.abs(days) > 1) return undefined;

  return capitalize(
    new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(days, 'day'),
    locale,
  );
}

function timeAgo(elapsed: number, locale: string): string | undefined {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'narrow' });

  if (elapsed < 60_000) return format.format(0, 'second');

  if (elapsed < 3_600_000) return format.format(-Math.floor(elapsed / 60_000), 'minute');

  if (elapsed < DAY) return format.format(-Math.floor(elapsed / 3_600_000), 'hour');

  return undefined;
}

function defaultText({
  card,
  instant,
  kind,
  locale,
  now,
  nowWall,
  wall,
}: {
  card?: boolean;
  instant: number;
  kind: Kind;
  locale: string;
  now: number;
  nowWall: Date;
  wall: Date;
}): string {
  const days = dayIndex(wall) - dayIndex(nowWall);

  switch (kind) {
    case 'time':
      return shortTime(wall, locale);
    case 'month':
      return new Intl.DateTimeFormat(locale, {
        month: 'short',
        timeZone: 'UTC',
        year: 'numeric',
      }).format(asUTC(wall));
    case 'stamp':
      return (
        timeAgo(now - instant, locale) ??
        (days === -1 ? nearDay(days, locale) : undefined) ??
        shortDay(wall, nowWall, locale)
      );
    case 'dateTime': {
      const near = nearDay(days, locale);
      const midnight = wall.getHours() === 0 && wall.getMinutes() === 0;

      if (card && (midnight || (days !== 0 && days !== 1))) {
        return near ?? shortDay(wall, nowWall, locale);
      }

      const time = shortTime(wall, locale);

      return near ? `${near} ${time}` : `${shortDay(wall, nowWall, locale)}, ${time}`;
    }

    default:
      return nearDay(days, locale) ?? shortDay(wall, nowWall, locale);
  }
}

/**
 * A record's date as every FrogBot view writes it. The field's `admin.date.displayFormat` wins,
 * then the app's `admin.dateFormat` when it set one, then FrogBot's default: "Today",
 * "Tomorrow" and "Yesterday" for near days, "Dec 11" otherwise ("Dec 11, 2027" in another year),
 * with the time for date-and-time fields ("Tomorrow 9:30 AM") and "5m ago" for `createdAt` and
 * `updatedAt`. The zone is the field's saved zone, else UTC for a day-only (`isDayOnly`) or
 * month-only field (Payload stores those at 12:00 UTC, so the day is the same in every zone), else
 * the viewer's, so the server and the browser write the same text for the same `timeZone` and `now`. `overdue` is set for a day or
 * date-and-time value before today on a record that isn't done (`done: false`). `card` hides
 * the default time except today or tomorrow away from midnight ("Today 3 PM", "Dec 20").
 * Returns `undefined` for a value that isn't a date.
 */
export function formatRecordDate(
  value: unknown,
  {
    card,
    done,
    field,
    row,
    ...context
  }: RecordDateContext & {
    card?: boolean;
    done?: boolean;
    field: RecordDateField;
    row?: unknown;
  },
): RecordDate | undefined {
  const saved = savedTimeZone(field, row);
  const timeZone = saved ?? context.timeZone;
  const wall = toWall(value, saved ?? (isDateOnly(field) ? 'UTC' : timeZone));

  if (!wall) return undefined;

  const now = new Date(context.now).getTime();
  const nowWall = new TZDate(now, timeZone);
  const kind = kindOf(field);
  const pattern = resolveDateFormat(field, context.dateFormat);

  const text = pattern
    ? format(wall, pattern, { locale: context.dateFNS })
    : defaultText({
        card,
        instant: wall.getTime(),
        kind,
        locale: context.locale,
        now,
        nowWall,
        wall,
      });

  return {
    dateTime:
      typeof value === 'string' && DATE_ONLY.test(value)
        ? value
        : new Date(wall.getTime()).toISOString(),
    days: dayIndex(wall) - dayIndex(nowWall),
    overdue:
      done === false &&
      (kind === 'day' || kind === 'dateTime') &&
      dayIndex(wall) < dayIndex(nowWall),
    text: plainSpaces(text),
  };
}

/**
 * Two dates on different days as one short range: "Dec 7 – 11", "Dec 28 – Jan 4", with the year
 * when either isn't this year. A field or app pattern formats both ends ("2026-12-07 – 2026-12-11").
 * The days only: a card range never shows times. `undefined` when either isn't a date or both fall
 * on the same day.
 */
export function formatRecordDateRange(
  start: { field: RecordDateField; value: unknown },
  end: { field: RecordDateField; value: unknown },
  { row, ...context }: RecordDateContext & { row?: unknown },
): string | undefined {
  const wallOf = ({ field, value }: { field: RecordDateField; value: unknown }) => {
    const saved = savedTimeZone(field, row);

    return toWall(value, saved ?? (isDateOnly(field) ? 'UTC' : context.timeZone));
  };

  const [from, to] = [wallOf(start), wallOf(end)];

  if (!from || !to || dayIndex(from) === dayIndex(to)) return undefined;

  const pattern = resolveDateFormat(end.field, context.dateFormat);

  if (pattern) {
    return plainSpaces(
      `${format(from, pattern, { locale: context.dateFNS })} – ${format(to, pattern, { locale: context.dateFNS })}`,
    );
  }

  const year = new TZDate(new Date(context.now).getTime(), context.timeZone).getFullYear();
  const otherYear = from.getFullYear() !== year || to.getFullYear() !== year;
  const [a, b] = dayIndex(from) < dayIndex(to) ? [from, to] : [to, from];

  return plainSpaces(
    new Intl.DateTimeFormat(context.locale, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
      ...(otherYear ? { year: 'numeric' } : {}),
    })
      .formatRange(asUTC(a), asUTC(b))
      .replace(/\s*[–-]\s*/, ' – '),
  );
}

/**
 * The date-fns pattern a date input shows: the field's `displayFormat`, else the app's
 * `dateFormat`, else FrogBot's short form ("Dec 7", "Dec 7, 12:02 PM", the year only when it
 * isn't this year). Inputs can't show "Today", so the short form has no relative words.
 */
export function recordDatePattern(
  field: RecordDateField,
  {
    dateFormat,
    locale,
    now,
    value,
  }: { dateFormat?: string; locale: string; now: Date; value: unknown },
): string {
  const resolved = resolveDateFormat(field, dateFormat);

  if (resolved) return resolved;

  const hour12 = hourCycleFor(locale) === 'h12';
  const time = hour12 ? 'h:mm a' : 'HH:mm';
  const date =
    value instanceof Date || typeof value === 'string' || typeof value === 'number'
      ? new Date(value)
      : undefined;

  const day =
    date && !Number.isNaN(date.getTime()) && date.getFullYear() !== now.getFullYear()
      ? 'MMM d, yyyy'
      : 'MMM d';

  switch (kindOf(field)) {
    case 'dateTime':
      return `${day}, ${time}`;
    case 'month':
      return 'MMM yyyy';
    case 'time':
      return time;
    default:
      return day;
  }
}
