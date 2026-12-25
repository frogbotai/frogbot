import { describe, expect, it } from 'vitest';

import { getRangeWhere } from '../../../packages/ui/src/admin/views/Calendar/data.js';
import {
  centerTimelineDate,
  formatTimelineRange,
  getDayAt,
  getItemDays,
  getNowOffset,
  getRangeCenter,
  getTimelineRange,
  getWeekendDays,
  layoutTimelineBars,
  MODE_SPEC,
  moveTimelineItem,
  resizeTimelineItem,
  stepTimelineDate,
  type TimelineMode,
} from '../../../packages/ui/src/timeline/core.js';
import { getTicks } from '../../../packages/ui/src/timeline/ticks.js';

const LA = 'America/Los_Angeles';

describe('timeline range', () => {
  it('shows 3 weeks by day, 8 weeks by week, 6 months by month and 12 by quarter, from the date', () => {
    const range = (mode: TimelineMode) =>
      getTimelineRange({ date: '2026-06-17', mode, timeZone: LA });

    expect(range('day').days).toHaveLength(21);
    expect(range('day').days[0]).toBe('2026-06-17');
    expect(range('week').days).toHaveLength(56);
    expect(range('month').days.at(-1)).toBe('2026-12-16');
    expect(range('quarter').days.at(-1)).toBe('2027-06-16');
    expect(range('day').start).toBe('2026-06-17T07:00:00.000Z');
  });

  it('keeps week at 24px a day, and each mode’s step at half its track', () => {
    expect(MODE_SPEC.week.minDayWidth).toBe(24);
    expect(MODE_SPEC.day.minDayWidth).toBe(40);
    expect(MODE_SPEC.month.minDayWidth).toBe(6);
    expect(MODE_SPEC.quarter.minDayWidth).toBe(3);
  });

  it('reads the range in the browser zone', () => {
    const range = getTimelineRange({
      date: '2026-06-14T03:00:00.000Z',
      mode: 'day',
      timeZone: LA,
    });

    expect(range.days[0]).toBe('2026-06-13');
  });

  it('steps 1 week by day, 4 weeks by week, 3 months by month and 6 by quarter', () => {
    const step = (mode: TimelineMode, direction: 1 | -1) =>
      stepTimelineDate({ date: '2026-06-17', direction, mode, timeZone: 'UTC' });

    expect(step('day', 1)).toBe('2026-06-24');
    expect(step('week', -1)).toBe('2026-05-20');
    expect(step('month', 1)).toBe('2026-09-17');
    expect(step('quarter', -1)).toBe('2025-12-17');
  });

  it('centres a day, so Today and a mode switch keep it in the middle', () => {
    expect(centerTimelineDate('2026-06-17', 'day')).toBe('2026-06-07');
    expect(centerTimelineDate('2026-06-17', 'week')).toBe('2026-05-20');
    expect(centerTimelineDate('2026-06-17', 'month')).toBe('2026-03-17');
    expect(centerTimelineDate('2026-06-17', 'quarter')).toBe('2025-12-17');
    expect(centerTimelineDate('2026-05-31', 'month')).toBe('2026-02-28');
  });

  it('keeps mid-January in view from week to month and back', () => {
    const week = getTimelineRange({ date: '2026-12-20', mode: 'week' });
    const center = getRangeCenter(week);
    const month = getTimelineRange({ date: centerTimelineDate(center, 'month'), mode: 'month' });
    const back = getTimelineRange({
      date: centerTimelineDate(getRangeCenter(month), 'week'),
      mode: 'week',
    });

    expect(center).toBe('2027-01-17');
    expect(month.days).toContain('2027-01-17');
    expect(back.days).toContain('2027-01-15');
    expect(getRangeCenter(back)).toBe(getRangeCenter(month));
  });

  it('labels the range in the locale', () => {
    expect(formatTimelineRange(getTimelineRange({ date: '2026-06-14', mode: 'day' }))).toBe(
      'Jun 14 – Jul 4, 2026',
    );
    expect(formatTimelineRange(getTimelineRange({ date: '2026-12-20', mode: 'day' }))).toBe(
      'Dec 20, 2026 – Jan 9, 2027',
    );
    expect(
      formatTimelineRange(getTimelineRange({ date: '2026-06-14', mode: 'day' }), 'de-DE'),
    ).toBe('14. Juni – 4. Juli 2026');
  });

  it('a phone header gets the short label, without the year or a repeated month (314 rule 2)', () => {
    const week = getTimelineRange({ compact: true, date: '2026-09-06', mode: 'day' });
    const short = (range: ReturnType<typeof getTimelineRange>) =>
      formatTimelineRange(range, 'en-US', true).replace(/\s/g, ' ');

    expect(short(week)).toBe('Sep 6 – 12');
    expect(short(getTimelineRange({ date: '2026-06-14', mode: 'day' }))).toBe('Jun 14 – Jul 4');
  });
});

describe('timeline header', () => {
  const ticks = (mode: TimelineMode, date: string, weekStartsOn = 0) =>
    getTicks(getTimelineRange({ date, mode }), mode, { weekStartsOn });

  it('shows the month over each day by day, with weekends marked', () => {
    const { bottom, lines, top } = ticks('day', '2026-11-29');

    expect(top.map(({ label, span }) => [label, span])).toEqual([
      ['November 2026', 2],
      ['December 2026', 19],
    ]);
    expect(bottom.slice(0, 3).map(({ label }) => label)).toEqual(['S 29', 'M 30', 'T 1']);
    expect(bottom[0].weekend).toBe(true);
    expect(lines).toHaveLength(21);
  });

  it('shows week ranges over weekday letters by week, from the week start, with a faint line every day', () => {
    const sunday = ticks('week', '2026-12-06');
    const monday = ticks('week', '2026-12-06', 1);

    expect(sunday.top[0]).toMatchObject({ first: 0, span: 7 });
    expect(sunday.top[0].label).toMatch(/^Dec 6\s–\s12, 2026$/);
    expect(sunday.bottom.slice(0, 7).map(({ label }) => label)).toEqual([
      'S',
      'M',
      'T',
      'W',
      'T',
      'F',
      'S',
    ]);
    expect(sunday.bottom[0].weekend).toBe(true);
    expect(sunday.bottom[1].weekend).toBe(false);
    expect(sunday.lines.filter(({ faint }) => !faint).map(({ first }) => first)).toEqual([
      0, 7, 14, 21, 28, 35, 42, 49,
    ]);
    expect(sunday.minor).toEqual({ offset: 0, period: 1 });
    expect(monday.top[0]).toMatchObject({ first: 0, span: 1 });
    expect(monday.top[0].label).toMatch(/^Nov 30\s–\sDec 6, 2026$/);
    expect(monday.top[1].first).toBe(1);
  });

  it('shows quarters over months by month, with a faint line every week', () => {
    const { bottom, minor, top } = ticks('month', '2026-11-01');

    expect(top.map(({ label }) => label)).toEqual(['Q4 2026', 'Q1 2027', 'Q2 2027']);
    expect(bottom.map(({ label }) => label)).toEqual(['Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr']);
    expect(minor).toEqual({ offset: 0, period: 7 });
  });

  it('shows 12 months at quarter, as quarters over month names, with strong quarter lines', () => {
    const { bottom, lines, top } = ticks('quarter', '2026-10-01');

    expect(top.map(({ label }) => label)).toEqual(['Q4 2026', 'Q1 2027', 'Q2 2027', 'Q3 2027']);
    expect(bottom.map(({ label }) => label).slice(0, 4)).toEqual(['Oct', 'Nov', 'Dec', 'Jan']);
    expect(lines.filter(({ faint }) => faint)).toHaveLength(8);
    expect(lines.filter(({ faint }) => !faint)).toHaveLength(4);
  });
});

describe('timeline bars', () => {
  const range = getTimelineRange({ date: '2026-06-14', mode: 'day', timeZone: 'UTC' });

  it('reads a timed value in the zone and a date-only value on its UTC day', () => {
    const item = { end: '2026-06-20T12:00:00.000Z', id: '1', start: '2026-06-16T02:00:00.000Z' };

    expect(getItemDays(item, LA)).toEqual({ first: '2026-06-15', last: '2026-06-20' });
    expect(getItemDays(item, LA, { end: true, start: true })).toEqual({
      first: '2026-06-16',
      last: '2026-06-20',
    });
  });

  it('gives a one-date record one day, on whichever date it has', () => {
    expect(getItemDays({ id: '1', start: '2026-06-16T12:00:00.000Z' }, 'UTC')).toEqual({
      first: '2026-06-16',
      last: '2026-06-16',
    });
    expect(getItemDays({ end: '2026-06-20T12:00:00.000Z', id: '1' }, 'UTC')).toEqual({
      first: '2026-06-20',
      last: '2026-06-20',
    });
    expect(getItemDays({ id: '1' }, 'UTC')).toBeUndefined();
  });

  it('ends a timed bar at midnight on the day before', () => {
    expect(
      getItemDays(
        { end: '2026-06-18T00:00:00.000Z', id: '1', start: '2026-06-16T00:00:00.000Z' },
        'UTC',
      ),
    ).toEqual({ first: '2026-06-16', last: '2026-06-17' });
  });

  it('packs overlapping bars into rows and lets others share one', () => {
    const at = (day: number) => `2026-06-${String(day).padStart(2, '0')}T12:00:00.000Z`;
    const { bars, rows } = layoutTimelineBars(
      [
        { end: at(18), id: 'a', start: at(15) },
        { end: at(20), id: 'b', start: at(17) },
        { end: at(22), id: 'c', start: at(19) },
        { end: at(16), id: 'd', start: at(16) },
      ],
      range,
    );

    const row = (id: string) => bars.find((bar) => bar.item.id === id)?.row;

    expect(rows).toBe(2);
    expect(row('a')).toBe(0);
    expect(row('d')).toBe(1);
    expect(row('b')).toBe(1);
    expect(row('c')).toBe(0);
  });

  it('keeps a bar wider than its days from sharing a row with the next day', () => {
    const at = (day: number) => `2026-06-${String(day).padStart(2, '0')}T12:00:00.000Z`;
    const items = [
      { end: at(16), id: 'a', start: at(16) },
      { end: at(17), id: 'b', start: at(17) },
      { end: at(18), id: 'c', start: at(18) },
    ];

    const rowsOf = (minDays: number) =>
      layoutTimelineBars(items, range, { minDays }).bars.map(({ item, row }) => [item.id, row]);

    expect(rowsOf(1)).toEqual([
      ['a', 0],
      ['b', 0],
      ['c', 0],
    ]);
    expect(rowsOf(2)).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 0],
    ]);
  });

  it('stacks bars in the order given when ordered, filling gaps a later bar fits', () => {
    const at = (day: number) => `2026-06-${String(day).padStart(2, '0')}T12:00:00.000Z`;
    const items = [
      { end: at(22), id: 'late', start: at(20) },
      { end: at(21), id: 'long', start: at(15) },
      { end: at(17), id: 'early', start: at(15) },
    ];

    const rowsOf = (ordered: boolean) =>
      layoutTimelineBars(items, range, { ordered }).bars.map(({ item, row }) => [item.id, row]);

    expect(rowsOf(true)).toEqual([
      ['late', 0],
      ['long', 1],
      ['early', 0],
    ]);
    expect(rowsOf(false)).toEqual([
      ['long', 0],
      ['early', 1],
      ['late', 1],
    ]);
  });

  it('clips bars at the range and drops ones outside it', () => {
    const { bars } = layoutTimelineBars(
      [
        { end: '2026-06-16T12:00:00.000Z', id: 'left', start: '2026-06-01T12:00:00.000Z' },
        { end: '2026-07-30T12:00:00.000Z', id: 'right', start: '2026-06-26T12:00:00.000Z' },
        { end: '2026-06-02T12:00:00.000Z', id: 'gone', start: '2026-06-01T12:00:00.000Z' },
      ],
      range,
    );

    expect(
      bars.map(({ clippedEnd, clippedStart, first, item, last }) => [
        item.id,
        first,
        last,
        clippedStart,
        clippedEnd,
      ]),
    ).toEqual([
      ['left', 0, 2, true, false],
      ['right', 12, 20, false, true],
    ]);
  });

  it('reserves room for labels, so one-day bars on consecutive days take a row each', () => {
    const at = (day: number) => `2026-06-${String(day).padStart(2, '0')}T12:00:00.000Z`;
    const items = [16, 17, 18].map((day) => ({ end: at(day), id: String(day), start: at(day) }));
    const { bars, rows } = layoutTimelineBars(items, range, { reserve: () => 4 });

    expect(rows).toBe(3);
    expect(bars.map(({ row }) => row)).toEqual([0, 1, 2]);
    expect(layoutTimelineBars(items, range, { reserve: () => 1 }).rows).toBe(1);
  });

  it('maps a pointer to the day under it', () => {
    const track = { left: 100, width: 1400 };

    expect(getDayAt(100, track, 14)).toBe(0);
    expect(getDayAt(299, track, 14)).toBe(1);
    expect(getDayAt(2000, track, 14)).toBe(13);
    expect(getDayAt(0, track, 14)).toBe(0);
  });
});

describe('timeline move and resize', () => {
  const item = { end: '2026-06-18T17:30:00.000Z', id: '1', start: '2026-06-15T16:00:00.000Z' };

  it('moves both dates by whole days and keeps the time of day across a DST change', () => {
    expect(moveTimelineItem(item, 3, LA)).toMatchObject({
      end: '2026-06-21T17:30:00.000Z',
      start: '2026-06-18T16:00:00.000Z',
    });

    expect(moveTimelineItem({ id: '2', start: '2026-11-02T17:00:00.000Z' }, -2, LA)).toMatchObject({
      end: undefined,
      start: '2026-10-31T16:00:00.000Z',
    });
  });

  it('keeps date-only values at noon UTC', () => {
    expect(
      moveTimelineItem(
        { end: '2026-06-18T12:00:00.000Z', id: '1', start: '2026-06-15T12:00:00.000Z' },
        2,
        LA,
        { end: true, start: true },
      ),
    ).toMatchObject({ end: '2026-06-20T12:00:00.000Z', start: '2026-06-17T12:00:00.000Z' });
  });

  it('puts a date-only value stored at midnight UTC back at noon when it moves', () => {
    const item = { id: 'a', start: '2026-06-10T00:00:00.000Z' };

    expect(moveTimelineItem(item, 1, LA, { start: true })).toMatchObject({
      start: '2026-06-11T12:00:00.000Z',
    });
  });

  it('moves only the date a one-date record has', () => {
    expect(moveTimelineItem({ end: '2026-06-18T12:00:00.000Z', id: '1' }, 1, 'UTC')).toEqual({
      end: '2026-06-19T12:00:00.000Z',
      item: { end: '2026-06-18T12:00:00.000Z', id: '1' },
      start: undefined,
    });
  });

  it('drags one edge and never puts the end before the start', () => {
    expect(resizeTimelineItem(item, 'end', 2, 'UTC')).toMatchObject({
      end: '2026-06-20T17:30:00.000Z',
      start: item.start,
    });
    expect(resizeTimelineItem(item, 'start', -1, 'UTC')).toMatchObject({
      end: item.end,
      start: '2026-06-14T16:00:00.000Z',
    });
    expect(resizeTimelineItem(item, 'end', -10, 'UTC')).toMatchObject({
      end: '2026-06-15T17:30:00.000Z',
      start: item.start,
    });
    expect(resizeTimelineItem(item, 'start', 10, 'UTC')).toMatchObject({
      end: item.end,
      start: '2026-06-18T16:00:00.000Z',
    });
    expect(
      resizeTimelineItem(
        { end: '2026-06-18T09:00:00.000Z', id: '2', start: '2026-06-15T16:00:00.000Z' },
        'start',
        10,
        'UTC',
      ),
    ).toMatchObject({ end: '2026-06-18T09:00:00.000Z', start: '2026-06-18T09:00:00.000Z' });
  });

  it('fills in a missing date from the free edge', () => {
    expect(
      resizeTimelineItem({ end: '2026-06-20T12:00:00.000Z', id: '1' }, 'start', -3, 'UTC'),
    ).toMatchObject({ end: '2026-06-20T12:00:00.000Z', start: '2026-06-17T12:00:00.000Z' });
    expect(
      resizeTimelineItem({ id: '1', start: '2026-06-12T09:00:00.000Z' }, 'end', 2, 'UTC', {
        end: true,
      }),
    ).toMatchObject({ end: '2026-06-14T12:00:00.000Z', start: '2026-06-12T09:00:00.000Z' });
  });
});

describe('timeline resize edge cases', () => {
  it('stops the left edge at the bar end when the timed end is at midnight', () => {
    const item = { end: '2026-06-12T07:00:00.000Z', id: 'a', start: '2026-06-10T16:00:00.000Z' };

    expect(getItemDays(item, LA)).toEqual({ first: '2026-06-10', last: '2026-06-11' });

    const change = resizeTimelineItem(item, 'start', 3, LA);

    expect(getItemDays({ ...item, end: change.end, start: change.start }, LA)).toEqual({
      first: '2026-06-11',
      last: '2026-06-11',
    });
  });

  it('shows an end-only record ending at midnight on the day before, as with a start', () => {
    const item = { end: '2026-06-12T07:00:00.000Z', id: 'b' };

    expect(getItemDays(item, LA)).toEqual({ first: '2026-06-11', last: '2026-06-11' });

    const change = resizeTimelineItem(item, 'start', -2, LA);

    expect(change.end).toBe(item.end);
    expect(getItemDays({ ...item, start: change.start }, LA)).toEqual({
      first: '2026-06-09',
      last: '2026-06-11',
    });
  });

  it('clamps a date-only end to noon on the start day, not to the timed start instant', () => {
    const item = { end: '2026-06-12T12:00:00.000Z', id: 'c', start: '2026-06-11T03:00:00.000Z' };
    const dateOnly = { end: true };

    expect(getItemDays(item, LA, dateOnly)).toEqual({ first: '2026-06-10', last: '2026-06-12' });

    const change = resizeTimelineItem(item, 'end', -5, LA, dateOnly);

    expect(change.end).toBe('2026-06-10T12:00:00.000Z');
    expect(getItemDays({ ...item, end: change.end }, LA, dateOnly)).toEqual({
      first: '2026-06-10',
      last: '2026-06-10',
    });
  });

  it('fills a timed end from a date-only start on the dragged day in every zone', () => {
    const item = { id: 'd', start: '2026-06-10T12:00:00.000Z' };
    const dateOnly = { start: true };

    for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', LA, 'UTC']) {
      const change = resizeTimelineItem(item, 'end', 2, zone, dateOnly);

      expect(getItemDays({ ...item, end: change.end }, zone, dateOnly)).toEqual({
        first: '2026-06-10',
        last: '2026-06-12',
      });
    }
  });

  it('fills a timed end from a timed start at midnight on the dragged day', () => {
    const item = { id: 'e', start: '2026-06-10T00:00:00.000Z' };
    const change = resizeTimelineItem(item, 'end', 2, 'UTC');

    expect(getItemDays({ ...item, end: change.end }, 'UTC')).toEqual({
      first: '2026-06-10',
      last: '2026-06-12',
    });
  });
});

describe('range query', () => {
  const range = { end: '2026-06-28T00:00:00.000Z', start: '2026-06-14T00:00:00.000Z' };

  it('keeps the calendar query for records with a start', () => {
    expect(getRangeWhere({ end: 'endsAt', range, start: 'startsAt' })).toEqual({
      and: [
        { startsAt: { less_than_equal: range.end } },
        {
          or: [
            { endsAt: { greater_than_equal: range.start } },
            {
              and: [
                { endsAt: { exists: false } },
                { startsAt: { greater_than_equal: range.start } },
              ],
            },
          ],
        },
      ],
    });
    expect(getRangeWhere({ range, start: 'startsAt' })).toEqual({
      and: [
        { startsAt: { less_than_equal: range.end } },
        { startsAt: { greater_than_equal: range.start } },
      ],
    });
  });

  it('adds end-only records inside the range for the timeline, in one flat or', () => {
    expect(getRangeWhere({ end: 'endsAt', endOnly: true, range, start: 'startsAt' })).toEqual({
      or: [
        {
          and: [
            { startsAt: { less_than_equal: range.end } },
            { endsAt: { greater_than_equal: range.start } },
          ],
        },
        {
          and: [
            { endsAt: { exists: false } },
            { startsAt: { greater_than_equal: range.start } },
            { startsAt: { less_than_equal: range.end } },
          ],
        },
        {
          and: [
            { startsAt: { exists: false } },
            { endsAt: { greater_than_equal: range.start } },
            { endsAt: { less_than_equal: range.end } },
          ],
        },
      ],
    });
  });
});

describe('timeline today and weekends', () => {
  const days = ['2026-06-14', '2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18'];

  it('puts the now line at the time of day by day and mid-column otherwise', () => {
    const noon = Date.parse('2026-06-17T12:00:00.000Z');
    const morning = Date.parse('2026-06-17T06:00:00.000Z');

    expect(getNowOffset({ days, mode: 'day', now: noon, timeZone: 'UTC' })).toBe(3.5);
    expect(getNowOffset({ days, mode: 'day', now: morning, timeZone: 'UTC' })).toBe(3.25);
    expect(getNowOffset({ days, mode: 'week', now: morning, timeZone: 'UTC' })).toBe(3.5);
    expect(getNowOffset({ days, mode: 'month', now: noon, timeZone: 'UTC' })).toBe(3.5);
    expect(
      getNowOffset({
        days,
        mode: 'week',
        now: Date.parse('2026-07-01T12:00:00Z'),
        timeZone: 'UTC',
      }),
    ).toBeUndefined();
  });

  it('reads today in the zone', () => {
    const lateEvening = Date.parse('2026-06-18T03:00:00.000Z');

    expect(getNowOffset({ days, mode: 'week', now: lateEvening, timeZone: LA })).toBe(3.5);
  });

  it('shades Saturday and Sunday, or Friday and Saturday for Saturday weeks', () => {
    expect(getWeekendDays(0)).toEqual([6, 0]);
    expect(getWeekendDays(1)).toEqual([6, 0]);
    expect(getWeekendDays(6)).toEqual([5, 6]);
  });
});
