import { expect, it } from 'vitest';

import {
  formatRecordDate,
  type RecordDateField,
} from '../../../../../packages/ui/src/admin/fields/formatRecordDate';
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
