import { expect, it } from 'vitest';

import {
  formatRecordDate,
  isDayOnly,
  type RecordDateField,
} from '../../../../../packages/ui/src/admin/fields/formatRecordDate';
import {
  dateValue,
  parseDateInput,
} from '../../../../../packages/ui/src/admin/views/List/cellEdit/dateInput';
import { dayKey } from '../../../../../packages/ui/src/calendar/core/index';

const now = new Date('2026-12-08T15:00:00.000Z');

it('writes a dayOnly value on the same day the calendar places it, east of UTC+12', () => {
  const field: RecordDateField = {
    admin: { date: { pickerAppearance: 'dayOnly' } },
    name: 'dueDate',
    type: 'date',
  };

  const stored = '2026-12-11T12:00:00.000Z';

  expect(dayKey(`${dayKey(stored, 'UTC')}T12:00:00.000Z`, 'UTC')).toBe('2026-12-11');

  for (const timeZone of ['Pacific/Auckland', 'Pacific/Tongatapu', 'Pacific/Kiritimati']) {
    expect(
      formatRecordDate(stored, { field, locale: 'en-US', now, timeZone })?.text,
      timeZone,
    ).toBe('Dec 11');
  }
});

it('writes a date-only string in the process zone when no timeZone is given', () => {
  const field: RecordDateField = { name: 'dueDate', type: 'date' };

  expect(() => formatRecordDate('2026-12-11', { field, locale: 'en-US', now })).not.toThrow();
  expect(formatRecordDate('2026-12-11', { field, locale: 'en-US', now })?.text).toBe('Dec 11');
});

it("writes a picked day as that day in the process zone, whatever the field's day appearance", () => {
  const today = new Date(2026, 11, 8, 10);
  const stored = dateValue(parseDateInput('tomorrow', today)!);
  const later = new Date('2026-06-01T12:00:00.000Z');

  for (const appearance of [undefined, 'default', 'dayOnly']) {
    const field: RecordDateField = {
      admin: { date: { pickerAppearance: appearance } },
      name: 'dueDate',
      type: 'date',
    };

    expect(formatRecordDate(stored, { field, locale: 'en-US', now: today })?.text).toBe('Tomorrow');
    expect(isDayOnly(field), String(appearance)).toBe(true);

    for (const value of ['2026-12-09T00:00:00.000Z', '2026-12-09T12:00:00.000Z']) {
      expect(formatRecordDate(value, { field, locale: 'en-US', now: later })?.text, value).toBe(
        'Dec 9',
      );
    }
  }
});
