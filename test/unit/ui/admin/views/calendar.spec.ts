import type { FlattenedField } from 'payload';
import { describe, expect, it } from 'vitest';

import {
  calendarCreateRange,
  endOnlyRange,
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
import { barDays } from '../../../../../packages/ui/src/calendar/core/gesture.js';
import {
  expandToCells,
  getVisibleRange,
} from '../../../../../packages/ui/src/calendar/core/index.js';
import {
  isAllDayEvent,
  moveCalendarEvent,
} from '../../../../../packages/ui/src/calendar/useCalendar.js';
import { getItemDays } from '../../../../../packages/ui/src/timeline/core.js';

const drawnDays = (row: { end: string; start: string }, timeZone: string) =>
  expandToCells(
    [{ ...row, id: 'due' }],
    getVisibleRange({ date: '2026-06-10', days: 1, mode: 'month', timeZone, weekStartsOn: 0 }),
  ).map(({ cell }) => cell);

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
    expect(color('meeting')).toBe('var(--special-multiplayer-blue)');
    expect(color('meeting')).not.toBe(color('call'));
    expect(color(['meeting', 'call'])).toBe('var(--special-multiplayer-blue)');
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

describe('end-only records on the calendar (116 rule 8)', () => {
  it('a timed end at local midnight lands on the day the timeline gives it', () => {
    const end = '2026-06-12T07:00:00.000Z';
    const LA = 'America/Los_Angeles';
    const row = { ...endOnlyRange(end, { timeZone: LA }), id: 'due' };

    expect(row.end).toBe(end);
    expect(barDays(row, { timeZone: LA })).toEqual(['2026-06-11', '2026-06-11']);
    expect(getItemDays({ end, id: 'due' }, LA)?.first).toBe('2026-06-11');
    expect(drawnDays(row, LA)).toEqual(['2026-06-11']);
    expect(isAllDayEvent(row, { timeZone: LA })).toBe(false);
  });

  it('a timed end during the day is a chip at the end time', () => {
    const end = '2026-06-12T17:30:00.000Z';

    expect(endOnlyRange(end, { timeZone: 'America/Los_Angeles' })).toEqual({ end, start: end });
  });

  it('a date-only end with a timed start field fills its own day in a zone ahead of UTC', () => {
    const zone = 'Pacific/Auckland';
    const row = {
      ...endOnlyRange('2026-12-10T12:00:00.000Z', { endDateOnly: true, timeZone: zone }),
      id: 'due',
    };

    expect(isAllDayEvent(row, { timeZone: zone })).toBe(true);
    expect(barDays(row, { endDateOnly: true, timeZone: zone })).toEqual([
      '2026-12-10',
      '2026-12-10',
    ]);
  });

  it('a date-only end with a timed start field fills its own day behind UTC, and moves by days', () => {
    const LA = 'America/Los_Angeles';
    const row = {
      ...endOnlyRange('2026-06-10T12:00:00.000Z', { endDateOnly: true, timeZone: LA }),
      id: 'due',
    };

    expect(isAllDayEvent(row, { timeZone: LA })).toBe(true);
    expect(drawnDays(row, LA)).toEqual(['2026-06-10']);
    expect(
      moveCalendarEvent(
        row,
        { end: '', key: '2026-06-12', kind: 'day', start: '' },
        { endDateOnly: true, timeZone: LA },
      ),
    ).toMatchObject({ end: '2026-06-12T12:00:00.000Z', start: '2026-06-12T07:00:00.000Z' });
  });

  it('a date-only calendar keeps a date-only end at noon UTC', () => {
    const end = '2026-06-10T12:00:00.000Z';

    expect(endOnlyRange(end, { dateOnly: true, endDateOnly: true, timeZone: 'UTC' })).toEqual({
      end,
      start: end,
    });
  });
});
