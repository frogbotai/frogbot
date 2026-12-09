import { TZDate } from '@date-fns/tz';
import type { CalendarMode, OptionColor } from 'frogbot';
import type { ColumnPreference, FlattenedField } from 'payload';

import { parseCalendarDate } from '../../../calendar/core/index.js';
import { type CalendarCreate, createCalendarRange } from '../../../calendar/useCalendar.js';
import { pickOptionColor } from '../../fields/optionColor.js';

const eventBorderColors: Record<OptionColor, string> = {
  blue: 'var(--color-border-selected-strong)',
  gray: 'var(--color-border-strong)',
  green: 'var(--color-border-success-strong)',
  pink: 'var(--color-border-assistive-strong)',
  purple: 'var(--color-border-component-strong)',
  red: 'var(--color-border-danger-strong)',
  yellow: 'var(--color-border-warning-strong)',
};

export type CalendarPreferenceValue = {
  columns?: ColumnPreference[];
  date?: string;
  /** The calendar's mode, or the timeline's zoom. */
  mode?: string;
};

/** A calendar's modes when its view sets none. */
export const CALENDAR_MODES: CalendarMode[] = ['month', 'week', 'day'];

/**
 * The configured modes a view can use: the valid ones, once each, in order, or `fallback` when none
 * are, so a malformed `modes` that only warned in production still opens a working view.
 */
export function pickModes<TMode extends string>(
  configured: unknown,
  fallback: readonly TMode[],
): TMode[] {
  const valid = Array.isArray(configured)
    ? configured.filter((mode): mode is TMode => fallback.includes(mode as TMode))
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
