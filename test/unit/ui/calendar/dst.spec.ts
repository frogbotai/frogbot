import { describe, expect, it } from 'vitest';

import {
  classifyEvent,
  dayKey,
  expandToCells,
  getFloatingRange,
  getVisibleRange,
  isCompactMonth,
  segmentMinutes,
  shownDays,
  snapWall,
  stepCalendarDate,
  wallTimeToInstant,
  zoneLabel,
} from '../../../../packages/ui/src/calendar/core/index.js';
import {
  calendarTitle,
  formatEventTime,
} from '../../../../packages/ui/src/calendar/core/locale.js';

const NY = 'America/New_York';
const iso = (instant: number) => new Date(instant).toISOString();
const range = (date: string, timeZone: string) =>
  getVisibleRange({ date, mode: 'week', timeZone, weekStartsOn: 0 });

const segments = (start: string, end: string, timeZone: string, date = start) =>
  expandToCells([{ end, id: 'event', start }], range(date, timeZone)).map(
    ({ cell, end: to, start: from }) => ({
      cell,
      ...segmentMinutes(Date.parse(from), Date.parse(to), cell, timeZone),
    }),
  );

describe('calendar time zones and daylight saving (§13 tests 1–10)', () => {
  it('1: the week of 8 March 2026 in New York runs from 05:00Z to 04:00Z', () => {
    const week = range('2026-03-10T12:00:00Z', NY);

    expect(iso(Date.parse(week.start))).toBe('2026-03-08T05:00:00.000Z');
    expect(iso(Date.parse(week.end))).toBe('2026-03-15T04:00:00.000Z');
  });

  it('2: 01:00–04:00 on 8 March is 2 hours long and draws from minute 60 to 240', () => {
    const start = wallTimeToInstant('2026-03-08', 60, NY);
    const end = wallTimeToInstant('2026-03-08', 240, NY);

    expect((end - start) / 3_600_000).toBe(2);
    expect(segments(iso(start), iso(end), NY)).toEqual([
      { bottom: 240, cell: '2026-03-08', top: 60 },
    ]);
  });

  it('3: both 01:30s on 1 November draw at minute 90 and overlap', () => {
    const first = '2026-11-01T05:30:00.000Z';
    const second = '2026-11-01T06:30:00.000Z';
    const [a] = segments(first, '2026-11-01T06:00:00.000Z', NY);
    const [b] = segments(second, '2026-11-01T07:00:00.000Z', NY);

    expect(a).toEqual({ bottom: 120, cell: '2026-11-01', top: 90 });
    expect(b.top).toBe(90);
    expect(b.bottom).toBeGreaterThan(b.top);
  });

  it('3b: 1:30 EDT to 1:15 EST keeps a positive height', () => {
    const [piece] = segments('2026-11-01T05:30:00.000Z', '2026-11-01T06:15:00.000Z', NY);

    expect(piece.top).toBe(90);
    expect(piece.bottom).toBe(135);
    expect(
      formatEventTime('2026-11-01T05:30:00.000Z', '2026-11-01T06:15:00.000Z', {
        locale: 'en-US',
        timeZone: NY,
      }),
    ).toBe('1:30 EDT – 1:15 EST');
  });

  it('4: local midnight to midnight on 8 March (23 hours) is all day', () => {
    const start = iso(wallTimeToInstant('2026-03-08', 0, NY));
    const end = iso(wallTimeToInstant('2026-03-09', 0, NY));

    expect((Date.parse(end) - Date.parse(start)) / 3_600_000).toBe(23);
    expect(classifyEvent({ end, start }, { timeZone: NY })).toBe('allDay');
    expect(
      classifyEvent(
        {
          end: iso(wallTimeToInstant('2026-03-10', 23 * 60 + 59, NY)),
          start: iso(wallTimeToInstant('2026-03-10', 0, NY)),
        },
        { timeZone: NY },
      ),
    ).toBe('allDay');
    expect(
      classifyEvent(
        { end: '2026-03-10T22:00:00.000Z', start: '2026-03-10T14:00:00.000Z' },
        { timeZone: NY },
      ),
    ).toBe('timed');
  });

  it('5: 22:00–02:00 splits into two pieces', () => {
    expect(
      segments(
        iso(wallTimeToInstant('2026-03-10', 22 * 60, NY)),
        iso(wallTimeToInstant('2026-03-11', 120, NY)),
        NY,
      ),
    ).toEqual([
      { bottom: 1440, cell: '2026-03-10', top: 1320 },
      { bottom: 120, cell: '2026-03-11', top: 0 },
    ]);
  });

  it('6: 23:00–00:00 ends at 1440', () => {
    expect(
      segments(
        iso(wallTimeToInstant('2026-03-10', 23 * 60, NY)),
        iso(wallTimeToInstant('2026-03-11', 0, NY)),
        NY,
      ),
    ).toEqual([{ bottom: 1440, cell: '2026-03-10', top: 1380 }]);
  });

  it.each(['Asia/Tokyo', 'America/Los_Angeles'])(
    '7: a 2026-03-10 date-only value shows on Tuesday 10 March in %s',
    (timeZone) => {
      const floating = getFloatingRange(range('2026-03-10T12:00:00Z', timeZone));
      const cells = expandToCells(
        [{ end: '2026-03-10T12:00:00.000Z', id: 'due', start: '2026-03-10T12:00:00.000Z' }],
        floating,
      );

      expect(cells.map(({ cell }) => cell)).toEqual(['2026-03-10']);
    },
  );

  it('8: 09:00 in New York on 10 March shows at 13:00 in London', () => {
    const start = iso(wallTimeToInstant('2026-03-10', 9 * 60, NY));
    const end = iso(wallTimeToInstant('2026-03-10', 10 * 60, NY));

    expect(segments(start, end, 'Europe/London')).toEqual([
      { bottom: 840, cell: '2026-03-10', top: 780 },
    ]);
  });

  it('9: a pointer at wall 02:30 on 8 March moves forward by the gap to 07:30Z (03:30 EDT)', () => {
    expect(iso(wallTimeToInstant('2026-03-08', 150, NY))).toBe('2026-03-08T07:30:00.000Z');
  });

  it('10: a pointer at wall 01:30 on 1 November takes the first one, 05:30Z (01:30 EDT)', () => {
    expect(iso(wallTimeToInstant('2026-11-01', 90, NY))).toBe('2026-11-01T05:30:00.000Z');
  });

  it('labels the zone per visible day: EST in December, EDT in July, EDT → EST on 1 November', () => {
    const days = (date: string) => {
      const week = range(date, NY);

      return Array.from({ length: 7 }, (_, index) =>
        dayKey(Date.parse(week.start) + index * 86_400_000 + 43_200_000, NY),
      );
    };

    expect(zoneLabel(days('2026-12-09T12:00:00Z'), NY)).toBe('EST');
    expect(zoneLabel(days('2026-07-08T12:00:00Z'), NY)).toBe('EDT');
    expect(zoneLabel(days('2026-11-03T12:00:00Z'), NY)).toBe('EDT → EST');
    expect(zoneLabel(days('2026-03-10T12:00:00Z'), NY)).toBe('EST → EDT');
    expect(zoneLabel(['2026-12-09'], NY, { style: 'long' })).toBe('Eastern Standard Time');
  });
});

describe('the same matrix in other zones', () => {
  it('London: the 29 March gap and the 25 October repeat', () => {
    const zone = 'Europe/London';

    expect(iso(wallTimeToInstant('2026-03-29', 90, zone))).toBe('2026-03-29T01:30:00.000Z');
    expect(iso(wallTimeToInstant('2026-10-25', 90, zone))).toBe('2026-10-25T00:30:00.000Z');
    expect(
      classifyEvent(
        {
          end: iso(wallTimeToInstant('2026-10-26', 0, zone)),
          start: iso(wallTimeToInstant('2026-10-25', 0, zone)),
        },
        { timeZone: zone },
      ),
    ).toBe('allDay');
  });

  it('Kolkata: no daylight saving, and its half-hour offset snaps to its own :00', () => {
    const zone = 'Asia/Kolkata';

    expect(iso(wallTimeToInstant('2026-03-10', 9 * 60, zone))).toBe('2026-03-10T03:30:00.000Z');
    expect(iso(snapWall(Date.parse('2026-03-10T03:37:00.000Z'), zone, 15))).toBe(
      '2026-03-10T03:30:00.000Z',
    );
    expect(segments('2026-03-10T03:30:00.000Z', '2026-03-10T04:30:00.000Z', zone)).toEqual([
      { bottom: 600, cell: '2026-03-10', top: 540 },
    ]);
  });

  it('Lord Howe: a 30-minute gap moves 02:15 forward to 02:45, and the day is 23.5 hours', () => {
    const zone = 'Australia/Lord_Howe';
    const shifted = wallTimeToInstant('2026-10-04', 135, zone);

    expect(iso(shifted)).toBe('2026-10-03T15:45:00.000Z');
    expect(
      (wallTimeToInstant('2026-10-05', 0, zone) - wallTimeToInstant('2026-10-04', 0, zone)) /
        60_000,
    ).toBe(1410);
    expect(
      segments(
        iso(wallTimeToInstant('2026-10-04', 60, zone)),
        iso(wallTimeToInstant('2026-10-04', 240, zone)),
        zone,
      ),
    ).toEqual([{ bottom: 240, cell: '2026-10-04', top: 60 }]);
  });

  it('Kiritimati (+14): the week and a date-only value land on their own days', () => {
    const zone = 'Pacific/Kiritimati';
    const week = range('2026-03-10T12:00:00Z', zone);

    expect(iso(Date.parse(week.start))).toBe('2026-03-07T10:00:00.000Z');
    expect(dayKey('2026-03-09T11:00:00.000Z', zone)).toBe('2026-03-10');
    expect(
      expandToCells(
        [{ end: '2026-03-10T12:00:00.000Z', id: 'due', start: '2026-03-10T12:00:00.000Z' }],
        getFloatingRange(week),
      ).map(({ cell }) => cell),
    ).toEqual(['2026-03-10']);
  });
});

describe('snapWall (§6)', () => {
  const at = (wall: string) => Date.parse(`2026-03-10T${wall}Z`);

  it.each([
    ['10:07:00', 15, '2026-03-10T10:00:00.000Z'],
    ['10:07:30', 15, '2026-03-10T10:15:00.000Z'],
    ['10:08:00', 5, '2026-03-10T10:10:00.000Z'],
    ['10:29:00', 60, '2026-03-10T10:00:00.000Z'],
    ['10:30:00', 60, '2026-03-10T11:00:00.000Z'],
    ['23:53:00', 15, '2026-03-11T00:00:00.000Z'],
  ])('%s at %i → %s', (wall, step, expected) => {
    expect(iso(snapWall(at(wall), 'UTC', step))).toBe(expected);
  });
});

describe('days shown by calendar width (121)', () => {
  it('draws week as 3 days below 720 px, day as 1 and month as 6 weeks', () => {
    expect(shownDays('week', 390)).toBe(3);
    expect(shownDays('week', 600)).toBe(3);
    expect(shownDays('week', 719)).toBe(3);
    expect(shownDays('week', 720)).toBe(7);
    expect(shownDays('week', undefined)).toBe(7);
    expect(shownDays('day', 390)).toBe(1);
    expect(shownDays('month', 390)).toBe(42);
  });

  it('draws month compact below 480 px', () => {
    expect(isCompactMonth(390)).toBe(true);
    expect(isCompactMonth(479)).toBe(true);
    expect(isCompactMonth(480)).toBe(false);
    expect(isCompactMonth(undefined)).toBe(false);
  });

  it('starts a 3-day week at the focused date and pages by 3', () => {
    const week = getVisibleRange({
      date: '2026-12-09T15:00:00.000Z',
      days: 3,
      mode: 'week',
      timeZone: NY,
      weekStartsOn: 0,
    });

    expect(iso(Date.parse(week.start))).toBe('2026-12-09T05:00:00.000Z');
    expect(iso(Date.parse(week.end))).toBe('2026-12-12T05:00:00.000Z');
    expect(
      stepCalendarDate({
        date: '2026-12-09T15:00:00.000Z',
        days: 3,
        direction: 1,
        mode: 'week',
        timeZone: NY,
      }),
    ).toBe('2026-12-12T15:00:00.000Z');
  });
});

describe('days whose midnight is skipped', () => {
  it('a 3-day week in Santiago starting 6 September ends at the third midnight', () => {
    const shown = getVisibleRange({
      date: '2026-09-06T15:00:00.000Z',
      days: 3,
      mode: 'week',
      timeZone: 'America/Santiago',
    });

    expect(Date.parse(shown.start)).toBe(wallTimeToInstant('2026-09-06', 0, 'America/Santiago'));
    expect(Date.parse(shown.end)).toBe(wallTimeToInstant('2026-09-09', 0, 'America/Santiago'));
    expect(calendarTitle('week', shown, 'en-US')).toBe('Sep 6 – 8, 2026');
  });

  it('day and 7-day views in Havana on 8 March end at the next midnight', () => {
    const zone = 'America/Havana';
    const day = getVisibleRange({ date: '2026-03-08T17:00:00.000Z', mode: 'day', timeZone: zone });
    const week = getVisibleRange({
      date: '2026-03-08T17:00:00.000Z',
      mode: 'week',
      timeZone: zone,
    });

    expect(Date.parse(day.end)).toBe(wallTimeToInstant('2026-03-09', 0, zone));
    expect(Date.parse(week.end)).toBe(wallTimeToInstant('2026-03-15', 0, zone));
  });
});

describe('the zone label sees a change on the last shown day', () => {
  it('day view of 8 March in New York reads EST → EDT', () => {
    expect(zoneLabel(['2026-03-08'], NY)).toBe('EST → EDT');
  });

  it('a Monday-start week ending 8 March reads EST → EDT', () => {
    const days = ['02', '03', '04', '05', '06', '07', '08'].map((day) => `2026-03-${day}`);

    expect(zoneLabel(days, NY)).toBe('EST → EDT');
  });
});
