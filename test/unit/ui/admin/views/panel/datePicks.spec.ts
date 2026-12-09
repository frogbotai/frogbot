import { describe, expect, it } from 'vitest';

import {
  nearestStep,
  nextWeekday,
  pairRange,
  parseTypedDate,
  pickedValue,
  quickPicks,
} from '../../../../../../packages/ui/src/admin/views/panel/datePicks.js';

const now = new Date(2026, 11, 5, 10, 17);

const local = (date: Date | null | undefined) =>
  date
    ? `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
    : date;

describe('quickPicks', () => {
  it('offers Today, Tomorrow, next Monday, a week out and Clear, keeping the current time', () => {
    const picks = quickPicks({
      current: new Date(2026, 11, 1, 12, 2),
      now,
      required: false,
      withTime: true,
    });

    expect(picks.map(({ key }) => key)).toEqual([
      'today',
      'tomorrow',
      'nextWeek',
      'weekLater',
      'clear',
    ]);
    expect(picks.map(({ date }) => local(date))).toEqual([
      '2026-12-5 12:02',
      '2026-12-6 12:02',
      '2026-12-7 12:02',
      '2026-12-12 12:02',
      null,
    ]);
  });

  it('starts at 9:00 when the field is empty, and drops Clear on a required field', () => {
    const picks = quickPicks({ current: null, now, required: true, withTime: true });

    expect(picks.map(({ key }) => key)).not.toContain('clear');
    expect(local(picks[0].date)).toBe('2026-12-5 9:00');
  });

  it('stores a day without a time at noon UTC, as Payload’s picker does', () => {
    const [today] = quickPicks({ now, required: false, withTime: false });

    expect(today.date?.toISOString()).toBe('2026-12-05T12:00:00.000Z');
    expect(pickedValue(new Date(2026, 0, 31), { withTime: false }).toISOString()).toBe(
      '2026-01-31T12:00:00.000Z',
    );
  });

  it('counts next Monday from today, a full week ahead on a Monday', () => {
    expect(local(nextWeekday(now, 1))).toBe('2026-12-7 0:00');
    expect(local(nextWeekday(new Date(2026, 11, 7, 8), 1))).toBe('2026-12-14 0:00');
  });
});

describe('nearestStep', () => {
  it('rounds to the time list’s step and stays inside the day', () => {
    expect(nearestStep(new Date(2026, 0, 1, 12, 2), 30)).toEqual({ hours: 12, minutes: 0 });
    expect(nearestStep(new Date(2026, 0, 1, 10, 17), 15)).toEqual({ hours: 10, minutes: 15 });
    expect(nearestStep(new Date(2026, 0, 1, 23, 50), 30)).toEqual({ hours: 23, minutes: 30 });
  });
});

describe('parseTypedDate', () => {
  const parse = (text: string, locale?: string) =>
    local(parseTypedDate(text, { locale, now })?.date);

  it('reads words, weekdays and times', () => {
    expect(parse('today')).toBe('2026-12-5 0:00');
    expect(parse('tomorrow')).toBe('2026-12-6 0:00');
    expect(parse('tomorrow 3pm')).toBe('2026-12-6 15:00');
    expect(parse('fri')).toBe('2026-12-11 0:00');
    expect(parse('fri 3pm')).toBe('2026-12-11 15:00');
    expect(parse('Saturday')).toBe('2026-12-5 0:00');
    expect(parse('next sat')).toBe('2026-12-12 0:00');
  });

  it('reads month names, numeric dates in the locale’s order, and ISO dates', () => {
    expect(parse('dec 9')).toBe('2026-12-9 0:00');
    expect(parse('9 December 2027')).toBe('2027-12-9 0:00');
    expect(parse('dec 9 3:15pm')).toBe('2026-12-9 15:15');
    expect(parse('12/9')).toBe('2026-12-9 0:00');
    expect(parse('12/9', 'en-GB')).toBe('2026-9-12 0:00');
    expect(parse('2026-12-24')).toBe('2026-12-24 0:00');
  });

  it('applies a time alone to the current value, else today', () => {
    expect(parse('9:30')).toBe('2026-12-5 9:30');
    expect(local(parseTypedDate('15:00', { base: new Date(2026, 11, 1, 8), now })?.date)).toBe(
      '2026-12-1 15:00',
    );
    expect(parseTypedDate('9:30', { now })?.hasTime).toBe(true);
    expect(parseTypedDate('dec 9', { now })?.hasTime).toBe(false);
  });

  it('refuses junk and impossible dates', () => {
    for (const text of ['', 'junk', 'dec 32', '2/30', '25:00', '13pm', 'soon 9']) {
      expect(parseTypedDate(text, { now }), text).toBeUndefined();
    }
  });
});

describe('pairRange', () => {
  const day = (date: number) => new Date(2026, 11, date, 12, 2);

  it('moves the end by as much as a start moved past it, keeping the duration', () => {
    const pair = pairRange({ changed: 'start', end: day(7), previous: day(1), start: day(10) });

    expect(local(pair.end)).toBe('2026-12-16 12:02');
    expect(local(pair.start)).toBe('2026-12-10 12:02');
  });

  it('swaps an end set before the start', () => {
    const pair = pairRange({ changed: 'end', end: day(1), previous: day(9), start: day(5) });

    expect([local(pair.start), local(pair.end)]).toEqual(['2026-12-1 12:02', '2026-12-5 12:02']);
  });

  it('leaves an ordered or half-empty pair alone', () => {
    expect(pairRange({ changed: 'start', end: day(9), previous: day(1), start: day(3) })).toEqual({
      end: day(9),
      start: day(3),
    });
    expect(
      pairRange({ changed: 'start', end: null, previous: null, start: day(3) }).end,
    ).toBeNull();
  });

  it('keeps the end after the start when the saved pair was already out of order', () => {
    const at = (date: number) => new Date(2026, 11, date, 12);
    const moved = pairRange({ changed: 'start', end: at(7), previous: at(10), start: at(11) });

    expect(moved.end!.getTime()).toBeGreaterThanOrEqual(moved.start!.getTime());
  });

  it('reads numeric dates written with dots, as German, Russian and Polish do', () => {
    expect(local(parseTypedDate('9.12.', { locale: 'de', now })?.date)).toBe('2026-12-9 0:00');
    expect(local(parseTypedDate('9.12.2026', { locale: 'de', now })?.date)).toBe('2026-12-9 0:00');
  });

  it('reads 12am as midnight and 12pm as noon', () => {
    expect(parseTypedDate('12am', { now })?.date.getHours()).toBe(0);
    expect(parseTypedDate('12pm', { now })?.date.getHours()).toBe(12);
  });
});

describe('typed dates and pairs across zones', () => {
  const zone = process.env.TZ;
  const inZone = (name: string, run: () => void) => {
    process.env.TZ = name;

    try {
      run();
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  };

  it('refuses words that only start like a month', () => {
    for (const text of ['junk 5', 'decide 9', 'marshmallow 3', 'mayday 1', '5 octopus']) {
      expect(parseTypedDate(text, { now }), text).toBeUndefined();
    }

    expect(local(parseTypedDate('sept 3', { now })?.date)).toBe('2026-9-3 0:00');
  });

  it('keeps the stored day when a time alone is typed into a date-only field east of UTC+12', () => {
    inZone('Pacific/Auckland', () => {
      const stored = new Date('2026-12-05T12:00:00.000Z');
      const parsed = parseTypedDate('3pm', {
        base: stored,
        now: new Date(2026, 11, 9, 10),
        withTime: false,
      });

      expect(pickedValue(parsed!.date, { withTime: false }).toISOString()).toBe(
        '2026-12-05T12:00:00.000Z',
      );
    });
  });

  it('moves the end by whole days across a DST change, keeping its time of day', () => {
    inZone('America/New_York', () => {
      const pair = pairRange({
        changed: 'start',
        end: new Date(2026, 2, 10, 9),
        previous: new Date(2026, 2, 1, 9),
        start: new Date(2026, 2, 12, 9),
      });

      expect(local(pair.end)).toBe('2026-3-21 9:00');
    });
  });
});
