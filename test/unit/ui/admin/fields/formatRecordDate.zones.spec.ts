import { expect, it } from 'vitest';

import {
  formatRecordDate,
  type RecordDateField,
} from '../../../../../packages/ui/src/admin/fields/formatRecordDate';
import {
  dayKey as localDayKey,
  parseDateInput,
  pickedDateValue,
  readDay,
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

it('shows a day picked in the date menu on that day, in the cell and the menu, in any process zone', () => {
  const today = new Date(2026, 11, 8, 10);
  const tomorrow = parseDateInput('tomorrow', today)!;

  for (const pickerAppearance of [undefined, 'default', 'dayOnly']) {
    const field: RecordDateField = {
      admin: { date: { pickerAppearance } },
      name: 'dueDate',
      type: 'date',
    };

    const stored = pickedDateValue(tomorrow, { pickerAppearance });
    const shown = readDay(stored, { dayOnly: pickerAppearance === 'dayOnly' });

    expect(formatRecordDate(stored, { field, locale: 'en-US', now: today })?.text).toBe('Tomorrow');
    expect(shown && localDayKey(shown), String(pickerAppearance)).toBe(localDayKey(tomorrow));
  }
});

it('writes a dayOnly value on its stored day at midnight or noon UTC, in any process zone', () => {
  const field: RecordDateField = {
    admin: { date: { pickerAppearance: 'dayOnly' } },
    name: 'dueDate',
    type: 'date',
  };

  for (const value of ['2026-12-09T00:00:00.000Z', '2026-12-09T12:00:00.000Z']) {
    expect(
      formatRecordDate(value, { field, locale: 'en-US', now: new Date('2026-06-01') })?.text,
      value,
    ).toBe('Dec 9');
  }
});
