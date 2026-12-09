import type { FlattenedField } from 'payload';
import { describe, expect, it } from 'vitest';

import {
  calendarCreateRange,
  isDateOnly,
  pickModes,
  resolveCalendarDate,
  resolveCalendarMode,
  resolveEventColor,
} from '../../../../../packages/ui/src/admin/views/Calendar/data.js';
import {
  getViewPreferenceKey,
  resolveViewColumnPreferences,
} from '../../../../../packages/ui/src/admin/views/preferences.js';
import { moveCalendarEvent } from '../../../../../packages/ui/src/calendar/useCalendar.js';

describe('collection calendar', () => {
  it('resolves mode from URL, preference, then configuration', () => {
    expect(
      resolveCalendarMode({
        configuredModes: ['month', 'week'],
        preferenceMode: 'month',
        queryMode: 'week',
      }),
    ).toBe('week');
    expect(
      resolveCalendarMode({ configuredModes: ['month', 'week'], preferenceMode: 'week' }),
    ).toBe('week');
    expect(resolveCalendarMode({ configuredModes: ['day', 'week'] })).toBe('day');
    expect(resolveCalendarMode({ configuredModes: ['day', 'week'], defaultMode: 'week' })).toBe(
      'week',
    );
    expect(
      resolveCalendarMode({
        configuredModes: ['day', 'week'],
        defaultMode: 'week',
        preferenceMode: 'day',
      }),
    ).toBe('day');
  });

  it('resolves date from URL, preference, then today', () => {
    expect(
      resolveCalendarDate({
        preferenceDate: '2026-08-02',
        queryDate: '2026-09-06',
        today: '2026-09-01',
      }),
    ).toBe('2026-09-06');
    expect(resolveCalendarDate({ preferenceDate: '2026-08-02', today: '2026-09-01' })).toBe(
      '2026-08-02',
    );
    expect(resolveCalendarDate({ today: '2026-09-01' })).toBe('2026-09-01');
  });

  it('resolves columns from URL, preference, then configuration', () => {
    const preferenceColumns = [{ accessor: 'owner', active: true }];

    expect(
      resolveViewColumnPreferences({
        defaultFields: ['title'],
        preferenceColumns,
        queryColumns: '["status"]',
      }),
    ).toEqual([{ accessor: 'status', active: true }]);
    expect(resolveViewColumnPreferences({ defaultFields: ['title'], preferenceColumns })).toEqual(
      preferenceColumns,
    );
    expect(resolveViewColumnPreferences({ defaultFields: ['title'] })).toEqual([
      { accessor: 'title', active: true },
    ]);
    expect(getViewPreferenceKey('posts', 'schedule')).toBe('collection-posts-view-schedule');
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

  it("colors an event with its select option's color, not the raw value", () => {
    const optionColors = { call: 'green', meeting: 'blue' } as const;
    const color = (value: unknown) => resolveEventColor({ optionColors, value });

    expect(color('call')).toBe('var(--color-border-success-strong)');
    expect(color('meeting')).toBe('var(--color-border-selected-strong)');
    expect(color(['meeting', 'call'])).toBe('var(--color-border-selected-strong)');
    expect(color('unlisted')).toBe('var(--color-border-strong)');
    expect([undefined, null, '', []].map(color)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(resolveEventColor({ value: 'call' })).toBeUndefined();
  });

  it('keeps the time of a createdAt timestamp on a month move', async () => {
    const { sanitizeConfig } = await import('payload');
    const config = sanitizeConfig({
      collections: [{ fields: [{ name: 'title', type: 'text' }], slug: 'posts' }],
      secret: 'x',
    } as Parameters<typeof sanitizeConfig>[0]);

    const createdAt = config.collections[0]?.flattenedFields.find(
      (field) => field.name === 'createdAt',
    );

    const doc = { id: 'p', start: '2026-09-08T23:30:00.000Z' };
    const day = { end: '', key: '2026-09-10', kind: 'day' as const, start: '' };

    expect(isDateOnly(createdAt)).toBe(false);
    expect(
      moveCalendarEvent(doc, day, {
        dateOnly: isDateOnly(createdAt),
        from: '2026-09-08',
        timeZone: 'UTC',
      }),
    ).toMatchObject({ start: '2026-09-10T23:30:00.000Z' });
  });

  it('keeps only valid modes from a config that only warned in production', () => {
    const fallback = ['week', 'month', 'day'] as const;

    expect(pickModes('week', fallback)).toEqual(['week', 'month', 'day']);
    expect(pickModes(['quarter', 'day', 'day'], fallback)).toEqual(['day']);
    expect(pickModes(['quarter'], fallback)).toEqual(['week', 'month', 'day']);
    expect(pickModes(undefined, fallback)).toEqual(['week', 'month', 'day']);
    expect(pickModes(['month', 'week'], fallback)).toEqual(['month', 'week']);
  });

  it("fills the toolbar's create with the selected day at the next round hour", () => {
    const now = Date.parse('2026-03-02T14:20:00Z');

    expect(calendarCreateRange({ date: '2026-03-10', now, timeZone: 'America/New_York' })).toEqual({
      end: '2026-03-10T15:00:00.000Z',
      start: '2026-03-10T14:00:00.000Z',
    });
    expect(calendarCreateRange({ date: '2026-03-10', now, timeZone: 'UTC' })).toEqual({
      end: '2026-03-10T16:00:00.000Z',
      start: '2026-03-10T15:00:00.000Z',
    });
    expect(
      calendarCreateRange({ date: '2026-03-10', dateOnly: true, now, timeZone: 'UTC' }).start,
    ).toBe('2026-03-10T12:00:00.000Z');
    expect(
      calendarCreateRange({
        date: '2026-03-10',
        now: Date.parse('2026-03-02T23:40:00Z'),
        timeZone: 'UTC',
      }).start,
    ).toBe('2026-03-10T23:00:00.000Z');
  });
});
