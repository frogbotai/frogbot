import { TZDate } from '@date-fns/tz';
import type { CalendarMode, OptionColor } from 'frogbot';
import type { ColumnPreference, FlattenedField } from 'payload';

import {
  dateOnlyValue,
  dayKey,
  parseCalendarDate,
  wallTimeToInstant,
} from '../../../calendar/core/index.js';
import { clampHourHeight } from '../../../calendar/core/layout/scroll.js';
import { type CalendarCreate, createCalendarRange } from '../../../calendar/useCalendar.js';
import { pickOptionColor } from '../../fields/optionColor.js';

const eventBorderColors: Record<OptionColor, string> = {
  blue: 'var(--special-multiplayer-blue)',
  gray: 'var(--color-border-strong)',
  green: 'var(--color-border-success-strong)',
  pink: 'var(--color-border-assistive-strong)',
  purple: 'var(--color-border-component-strong)',
  red: 'var(--color-border-danger-strong)',
  yellow: 'var(--color-border-warning-strong)',
};

export type CalendarPreferenceValue = {
  /** Whether the week and day all-day row shows every row instead of its cap. */
  allDayExpanded?: boolean;
  columns?: ColumnPreference[];
  /** The last viewed date; only the timeline reads it, since a calendar always opens on today. */
  date?: string;
  /** The calendar's mode, or the timeline's zoom. */
  mode?: string;
  /** The user's zoom in 8 px steps, and the view `hourHeight` it was made against. */
  zoom?: { hourHeight: number; steps: number };
};

/** The header buttons' labels in the admin language, for the calendar and timeline headers. */
export function getModeLabels(
  t: (key: string) => string,
): Record<CalendarMode | 'fit' | 'quarter', string> {
  return {
    day: t('frogbot:modeDay'),
    fit: t('frogbot:fitToTasks'),
    month: t('frogbot:modeMonth'),
    quarter: t('frogbot:modeQuarter'),
    week: t('frogbot:modeWeek'),
  };
}

/** A calendar's modes when its view sets none. */
export const CALENDAR_MODES: CalendarMode[] = ['month', 'week', 'day'];

/**
 * The configured modes a view can use: the `known` ones, once each, in order, or `fallback` when
 * none are, so a malformed `modes` that only warned in production still opens a working view.
 */
export function pickModes<TMode extends string>(
  configured: unknown,
  fallback: readonly TMode[],
  known: readonly TMode[] = fallback,
): TMode[] {
  const valid = Array.isArray(configured)
    ? configured.filter((mode): mode is TMode => known.includes(mode as TMode))
    : [];

  return valid.length ? [...new Set(valid)] : [...fallback];
}

/** The mode a calendar or timeline opens in: the URL's, then the person's last, then the view's default, then its first. */
export function resolveCalendarMode<TMode extends string = CalendarMode>({
  configuredModes,
  defaultMode,
  fallbackModes = CALENDAR_MODES as TMode[],
  preferenceMode,
  queryMode,
}: {
  configuredModes?: TMode[];
  defaultMode?: TMode;
  fallbackModes?: TMode[];
  preferenceMode?: string;
  queryMode?: string;
}): TMode {
  const modes = configuredModes?.length ? configuredModes : fallbackModes;

  return (
    modes.find((mode) => mode === queryMode) ??
    modes.find((mode) => mode === preferenceMode) ??
    modes.find((mode) => mode === defaultMode) ??
    modes[0]
  );
}

export function resolveCalendarDate({
  preferenceDate,
  queryDate,
  today,
}: {
  preferenceDate?: string;
  queryDate?: string;
  today: string;
}): string {
  return queryDate || preferenceDate || today;
}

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
 * A date field set to pick only a day or a month: Payload stores its values at 12:00 UTC. A plain
 * date field can hold any instant, such as `createdAt` or a hook's timestamp, so it counts as timed.
 */
export function isDateOnly(field: FlattenedField | undefined): boolean {
  if (field?.type !== 'date') return false;
  const appearance = field.admin?.date?.pickerAppearance;

  return appearance === 'dayOnly' || appearance === 'monthOnly';
}

/** The CSS color for an event whose color field holds `value`, from the field's option colors. */
export function resolveEventColor({
  optionColors,
  value,
}: {
  optionColors?: Record<string, OptionColor>;
  value: unknown;
}): string | undefined {
  const first: unknown = Array.isArray(value) ? value[0] : value;

  if (first === undefined || first === null || first === '') return undefined;

  const color = pickOptionColor(optionColors, first);

  return color ? eventBorderColors[color] : undefined;
}

/**
 * The `where` that loads records overlapping a range: a start on or before its end, and an end
 * on or after its start, or no end and a start inside it. `endOnly` also loads records with no
 * start whose end falls inside the range, as the timeline shows them, in a flat `or` that stays
 * within the REST query's nesting depth.
 */
export function getRangeWhere({
  end,
  endOnly = false,
  range,
  start,
}: {
  end?: string;
  endOnly?: boolean;
  range: { end: string; start: string };
  start: string;
}): Record<string, unknown> {
  const overlaps = {
    and: [
      { [start]: { less_than_equal: range.end } },
      end
        ? {
            or: [
              { [end]: { greater_than_equal: range.start } },
              {
                and: [
                  { [end]: { exists: false } },
                  { [start]: { greater_than_equal: range.start } },
                ],
              },
            ],
          }
        : { [start]: { greater_than_equal: range.start } },
    ],
  };

  if (!endOnly || !end) return overlaps;

  return {
    or: [
      {
        and: [
          { [start]: { less_than_equal: range.end } },
          { [end]: { greater_than_equal: range.start } },
        ],
      },
      {
        and: [
          { [end]: { exists: false } },
          { [start]: { greater_than_equal: range.start } },
          { [start]: { less_than_equal: range.end } },
        ],
      },
      {
        and: [
          { [start]: { exists: false } },
          { [end]: { greater_than_equal: range.start } },
          { [end]: { less_than_equal: range.end } },
        ],
      },
    ],
  };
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
