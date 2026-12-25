import { dateOnlyValue } from '../../../../calendar/core/index.js';

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

function atDay(base: Date, offset: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
}

function monthIndex(word: string): number {
  const lower = word.toLowerCase();

  return lower.length < 3 ? -1 : MONTHS.findIndex((month) => month.startsWith(lower));
}

function valid(year: number, month: number, day: number): Date | undefined {
  const date = new Date(year, month, day);

  return date.getMonth() === month && date.getDate() === day ? date : undefined;
}

/**
 * A typed date as a local day: `today`, `tomorrow`, `yesterday`, `+3` or `-2` days from today,
 * `dec 12` or `12 dec` (this year), `dec 12 2027`, or `2026-12-12`. Anything else is undefined.
 */
export function parseDateInput(text: string, now = new Date()): Date | undefined {
  const input = text.trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');

  if (input === 'today') return atDay(now, 0);
  if (input === 'tomorrow') return atDay(now, 1);
  if (input === 'yesterday') return atDay(now, -1);

  const offset = /^([+-])(\d{1,3})d?$/.exec(input);

  if (offset) return atDay(now, (offset[1] === '-' ? -1 : 1) * Number(offset[2]));

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input);

  if (iso) return valid(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));

  const words = input.split(' ');
  const year = words.length === 3 && /^\d{4}$/.test(words[2]) ? Number(words[2]) : undefined;

  if (words.length !== 2 && year === undefined) return undefined;

  const [first, second] = words;
  const [month, day] = /^\d+$/.test(first)
    ? [monthIndex(second), Number(first)]
    : [monthIndex(first), Number(second)];

  if (month === -1 || !Number.isInteger(day)) return undefined;

  return valid(year ?? now.getFullYear(), month, day);
}

type DateField = {
  admin?: { date?: { pickerAppearance?: string } };
  timezone?: unknown;
  type: string;
};

/**
 * Whether a date field edits through `DateMenu`: a day, or a day and time, saved in the viewer's
 * zone. `timeOnly`, `monthOnly` and timezone fields keep Payload's own picker.
 */
export function isDateMenuField(field: { type: string }): boolean {
  const { admin, timezone, type } = field as DateField;

  return (
    type === 'date' &&
    !timezone &&
    [undefined, 'default', 'dayAndTime', 'dayOnly'].includes(admin?.date?.pickerAppearance)
  );
}

/** A local day as `YYYY-MM-DD`. */
export function localDayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The value a date field stores for a day: noon UTC for a day-only field, else the local time. */
export function dateValue(day: Date, { time }: { time?: string } = {}): string {
  if (time === undefined) return dateOnlyValue(localDayKey(day));

  const [hours = 0, minutes = 0] = time.split(':').map(Number);

  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes).toISOString();
}

/**
 * The value the date menu saves for a picked day. A `dayOnly` field stores the day at noon UTC
 * and reads it in UTC, the same day everywhere. A `dayAndTime` field stores `time` in the viewer's
 * zone. Any other date field holds an instant that reads in the viewer's zone, so it stores noon
 * there, the picked day for the viewer.
 */
export function pickedDateValue(
  day: Date,
  { pickerAppearance, time }: { pickerAppearance?: string; time?: string },
): string {
  if (pickerAppearance === 'dayOnly') return dateValue(day);

  return dateValue(day, { time: pickerAppearance === 'dayAndTime' && time ? time : '12:00' });
}

/** A stored date value as the local day it shows on, reading day-only values by their date. */
export function readDay(value: unknown, { dayOnly }: { dayOnly: boolean }): Date | undefined {
  if (typeof value !== 'string' || !value) return undefined;

  if (dayOnly && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);

    return new Date(year, month - 1, day);
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? undefined : date;
}
