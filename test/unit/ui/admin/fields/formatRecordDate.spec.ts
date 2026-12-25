import { de } from 'date-fns/locale';
import type { FlattenedField } from 'payload';
import { afterEach, describe, expect, it } from 'vitest';

import {
  formatRecordDate,
  formatRecordDateRange,
  isDateOnly,
  readDateSettings,
  type RecordDateField,
  recordDatePattern,
} from '../../../../../packages/ui/src/admin/fields/formatRecordDate';

const zone = 'America/New_York';
const now = new Date('2026-12-08T15:00:00.000Z');

const day: RecordDateField = { name: 'dueDate', type: 'date' };
const timed: RecordDateField = {
  admin: { date: { pickerAppearance: 'dayAndTime' } },
  name: 'dueDate',
  type: 'date',
};

const timeOnly: RecordDateField = {
  admin: { date: { pickerAppearance: 'timeOnly' } },
  name: 'opensAt',
  type: 'date',
};

const stamp: RecordDateField = { name: 'updatedAt', type: 'date' };

const text = (
  value: unknown,
  field: RecordDateField,
  options: { dateFormat?: string; locale?: string; row?: unknown; timeZone?: string } = {},
) => formatRecordDate(value, { field, locale: 'en-US', now, timeZone: zone, ...options })?.text;

const originalTZ = process.env.TZ;

afterEach(() => {
  process.env.TZ = originalTZ;
});

describe('formatRecordDate precedence', () => {
  it("uses the field's displayFormat first, then a set root dateFormat, then the default", () => {
    const value = '2026-12-11T19:00:00.000Z';
    const formatted = { ...day, admin: { date: { displayFormat: 'yyyy-MM-dd' } } };

    expect(text(value, formatted, { dateFormat: 'dd/MM/yyyy' })).toBe('2026-12-11');
    expect(text(value, day, { dateFormat: 'dd/MM/yyyy' })).toBe('11/12/2026');
    expect(text(value, day)).toBe('Dec 11');
    expect(text('2026-12-09T15:00:00.000Z', day)).toBe('Tomorrow');
  });

  it("applies the root dateFormat only when the app set it, not Payload's default", () => {
    expect(
      readDateSettings({
        custom: { frogbot: { dateFormatSet: false } },
        dateFormat: 'MMMM do yyyy, h:mm a',
      }),
    ).toEqual({
      dateFormat: undefined,
      weekStartsOn: undefined,
    });

    expect(
      readDateSettings({
        custom: { frogbot: { dateFormatSet: true, weekStartsOn: 1 } },
        dateFormat: 'dd/MM/yyyy',
      }),
    ).toEqual({ dateFormat: 'dd/MM/yyyy', weekStartsOn: 1 });
  });

  it('formats a pattern in the zone and with the date-fns locale', () => {
    const value = '2026-12-11T02:00:00.000Z';
    const formatted = { ...day, admin: { date: { displayFormat: 'd. MMMM yyyy' } } };

    expect(
      formatRecordDate(value, { dateFNS: de, field: formatted, locale: 'de', now, timeZone: zone })
        ?.text,
    ).toBe('10. Dezember 2026');
  });
});

describe('formatRecordDate default', () => {
  const table: [string, RecordDateField, string, string, string][] = [
    ['today', day, '2026-12-08T17:00:00.000Z', 'Today', 'Today'],
    ['tomorrow', day, '2026-12-09T17:00:00.000Z', 'Tomorrow', 'Tomorrow'],
    ['yesterday', day, '2026-12-07T17:00:00.000Z', 'Yesterday', 'Yesterday'],
    ['this year', day, '2026-12-11T17:00:00.000Z', 'Dec 11', '11 Dec'],
    ['another year', day, '2027-12-11T17:00:00.000Z', 'Dec 11, 2027', '11 Dec 2027'],
    ['timed today', timed, '2026-12-08T19:00:00.000Z', 'Today 2 PM', 'Today 14:00'],
    ['timed tomorrow', timed, '2026-12-09T14:30:00.000Z', 'Tomorrow 9:30 AM', 'Tomorrow 09:30'],
    ['timed later', timed, '2026-12-11T19:00:00.000Z', 'Dec 11, 2 PM', '11 Dec, 14:00'],
    ['timed later, minutes', timed, '2026-12-11T19:30:00.000Z', 'Dec 11, 2:30 PM', '11 Dec, 14:30'],
    ['time only', timeOnly, '2026-12-11T19:00:00.000Z', '2 PM', '14:00'],
    ['stamp minutes', stamp, '2026-12-08T14:55:00.000Z', '5m ago', '5 min ago'],
    ['stamp hours', stamp, '2026-12-08T12:00:00.000Z', '3h ago', '3 hr ago'],
    ['stamp yesterday', stamp, '2026-12-07T13:00:00.000Z', 'Yesterday', 'Yesterday'],
    ['stamp older', stamp, '2026-12-01T13:00:00.000Z', 'Dec 1', '1 Dec'],
  ];

  it.each(table)('%s', (_, field, value, us, gb) => {
    expect(text(value, field)).toBe(us);
    expect(text(value, field, { locale: 'en-GB' })).toBe(gb);
  });

  it('writes a date-only value as its calendar day in every zone', () => {
    expect(text('2026-12-11', day, { timeZone: 'Pacific/Kiritimati' })).toBe('Dec 11');
    expect(text('2026-12-11', day, { timeZone: 'Pacific/Pago_Pago' })).toBe('Dec 11');
  });

  it("uses a timezone field's saved zone before the viewer's", () => {
    const field = { ...day, timezone: true };
    const value = '2026-12-11T02:00:00.000Z';

    expect(text(value, field, { row: { dueDate_tz: 'Asia/Tokyo' } })).toBe('Dec 11');
    expect(text(value, field, { row: {} })).toBe('Dec 10');
  });

  it('returns nothing for a value that is not a date', () => {
    expect(text(null, day)).toBeUndefined();
    expect(text('soon', day)).toBeUndefined();
    expect(text('Acme 2', day)).toBeUndefined();
    expect(text('Project 12', day)).toBeUndefined();
  });
});

describe('formatRecordDate overdue', () => {
  const overdue = (value: string, done: boolean | undefined, field = day) =>
    formatRecordDate(value, { done, field, locale: 'en-US', now, timeZone: zone })?.overdue;

  it('marks a past day on an open record, whatever the pattern', () => {
    expect(overdue('2026-12-07T17:00:00.000Z', false)).toBe(true);
    expect(
      overdue('2026-12-07T17:00:00.000Z', false, {
        ...day,
        admin: { date: { displayFormat: 'yyyy-MM-dd' } },
      }),
    ).toBe(true);
  });

  it('leaves done records, records with no done field, today and timestamps alone', () => {
    expect(overdue('2026-12-07T17:00:00.000Z', true)).toBe(false);
    expect(overdue('2026-12-07T17:00:00.000Z', undefined)).toBe(false);
    expect(overdue('2026-12-08T13:00:00.000Z', false)).toBe(false);
    expect(overdue('2026-12-01T13:00:00.000Z', false, stamp)).toBe(false);
  });
});

describe('formatRecordDate on the server and in the browser', () => {
  it('writes the same text under any process zone when given the viewer zone and now', () => {
    const value = '2026-12-09T02:30:00.000Z';
    const results = ['UTC', 'America/New_York', 'Asia/Kolkata'].map((processZone) => {
      process.env.TZ = processZone;

      return [
        text(value, day),
        text(value, timed),
        text(value, day, { dateFormat: 'MMM d HH:mm' }),
      ];
    });

    expect(results[0]).toEqual(['Today', 'Today 9:30 PM', 'Dec 8 21:30']);
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });

  it('writes plain spaces, never the narrow no-break space some ICU builds use', () => {
    expect(text('2026-12-11T19:00:00.000Z', timed)).not.toMatch(/[\u00a0\u202f]/);
  });
});

describe('recordDatePattern', () => {
  const options = { locale: 'en-US', now };

  it('gives inputs the same precedence, with a short pattern and no relative words', () => {
    expect(recordDatePattern(day, { ...options, value: '2026-12-11T12:00:00.000Z' })).toBe('MMM d');
    expect(recordDatePattern(day, { ...options, value: '2027-01-11T12:00:00.000Z' })).toBe(
      'MMM d, yyyy',
    );

    expect(recordDatePattern(timed, { ...options, value: null })).toBe('MMM d, h:mm a');
    expect(recordDatePattern(timed, { ...options, locale: 'en-GB', value: null })).toBe(
      'MMM d, HH:mm',
    );

    expect(recordDatePattern(day, { ...options, dateFormat: 'dd/MM/yyyy', value: null })).toBe(
      'dd/MM/yyyy',
    );

    expect(
      recordDatePattern(
        { ...day, admin: { date: { displayFormat: 'yyyy-MM-dd' } } },
        { ...options, dateFormat: 'dd/MM/yyyy', value: null },
      ),
    ).toBe('yyyy-MM-dd');
  });
});

describe('formatRecordDate days and ranges for cards', () => {
  it('counts days from today in the viewer zone', () => {
    const days = (value: string) =>
      formatRecordDate(value, { field: day, locale: 'en-US', now, timeZone: zone })?.days;

    expect(days('2026-12-08T20:00:00.000Z')).toBe(0);
    expect(days('2026-12-09T20:00:00.000Z')).toBe(1);
    expect(days('2026-12-07T20:00:00.000Z')).toBe(-1);
    expect(days('2026-12-11T20:00:00.000Z')).toBe(3);
  });

  it('shows a time on a card only today or tomorrow, and never at midnight', () => {
    const card = (value: string) =>
      formatRecordDate(value, { card: true, field: timed, locale: 'en-US', now, timeZone: zone })
        ?.text;

    expect(card('2026-12-08T20:00:00.000Z')).toBe('Today 3 PM');
    expect(card('2026-12-09T14:15:00.000Z')).toBe('Tomorrow 9:15 AM');
    expect(card('2026-12-09T05:00:00.000Z')).toBe('Tomorrow');
    expect(card('2026-12-20T20:00:00.000Z')).toBe('Dec 20');
    expect(card('2026-12-07T20:00:00.000Z')).toBe('Yesterday');
  });

  it('writes two days as one short range, with the year only in another year', () => {
    const range = (from: string, to: string, dateFormat?: string) =>
      formatRecordDateRange(
        { field: { name: 'startDate', type: 'date' }, value: from },
        { field: day, value: to },
        { dateFormat, locale: 'en-US', now, timeZone: zone },
      );

    expect(range('2026-12-07T17:00:00.000Z', '2026-12-11T17:00:00.000Z')).toBe('Dec 7 – 11');
    expect(range('2026-12-28T17:00:00.000Z', '2027-01-04T17:00:00.000Z')).toBe(
      'Dec 28, 2026 – Jan 4, 2027',
    );
    expect(range('2026-12-07T17:00:00.000Z', '2026-12-11T17:00:00.000Z', 'dd/MM/yyyy')).toBe(
      '07/12/2026 – 11/12/2026',
    );
    expect(range('2026-12-11T13:00:00.000Z', '2026-12-11T17:00:00.000Z')).toBeUndefined();
    expect(range('not a date', '2026-12-11T17:00:00.000Z')).toBeUndefined();
  });

  it('treats only day and month pickers as date-only', () => {
    const date = (pickerAppearance?: string) =>
      ({
        admin: pickerAppearance ? { date: { pickerAppearance } } : {},
        name: 'due',
        type: 'date',
      }) as FlattenedField;

    expect(
      [undefined, 'default', 'dayOnly', 'monthOnly'].map((value) => isDateOnly(date(value))),
    ).toEqual([false, false, true, true]);
    expect(isDateOnly(date('dayAndTime'))).toBe(false);
    expect(isDateOnly({ name: 'title', type: 'text' })).toBe(false);
    expect(isDateOnly(undefined)).toBe(false);
  });
});
