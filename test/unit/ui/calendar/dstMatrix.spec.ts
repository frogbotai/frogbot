import { describe, expect, it } from 'vitest';

import {
  classifyEvent,
  dayKey,
  segmentMinutes,
  wallTimeToInstant,
} from '../../../../packages/ui/src/calendar/core/index.js';

const STEP = 15 * 60_000;
const wallOf = (t: number, zone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    hourCycle: 'h23',
    minute: 'numeric',
    timeZone: zone,
  }).formatToParts(t);

  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);

  return { day: dayKey(t, zone), m: part('hour') * 60 + part('minute') };
};

function wrongs(zone: string, days: string[]) {
  const out: string[] = [];

  for (const day of days) {
    const [y, mo, d] = day.split('-').map(Number);

    for (let m = 0; m < 1440; m += 15) {
      const wall = Date.UTC(y, mo - 1, d, 0, m);
      const hits: number[] = [];

      for (let t = wall - 16 * 3_600_000; t <= wall + 16 * 3_600_000; t += STEP) {
        const w = wallOf(t, zone);
        if (w.day === day && w.m === m) hits.push(t);
      }

      if (hits.length === 0) continue;
      const got = wallTimeToInstant(day, m, zone);
      if (got !== hits[0]) {
        const w = wallOf(got, zone);

        out.push(
          `${zone} ${day} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} -> ${w.day} ${Math.floor(w.m / 60)}:${String(w.m % 60).padStart(2, '0')}`,
        );
      }
    }
  }

  return out;
}

describe('wall times in every daylight-saving zone', () => {
  it.each([
    ['America/New_York', ['2026-03-08', '2026-11-01']],
    ['Europe/London', ['2026-03-29', '2026-10-25']],
    ['Australia/Lord_Howe', ['2026-04-05', '2026-10-04']],
    ['Pacific/Kiritimati', ['2026-06-01']],
    ['America/Santiago', ['2026-04-05', '2026-09-06']],
    ['Pacific/Chatham', ['2026-04-05', '2026-09-27']],
  ])('every existing wall time maps to its first instant in %s', (zone, days) => {
    expect(wrongs(zone, days)).toEqual([]);
  });

  it('a midnight-to-midnight event on a day with no midnight (Santiago, 6 Sep 2026) is all day', () => {
    const zone = 'America/Santiago';
    const start = wallTimeToInstant('2026-09-06', 0, zone);
    const end = wallTimeToInstant('2026-09-06', 1440, zone);

    expect(new Date(start).toISOString()).toBe('2026-09-06T04:00:00.000Z');
    expect(
      classifyEvent(
        { start: new Date(start).toISOString(), end: new Date(end).toISOString() },
        { timeZone: zone },
      ),
    ).toBe('allDay');
  });

  it('Lord Howe fall-back: 01:45 LHDT to 01:40 LHST keeps 25 real minutes', () => {
    const zone = 'Australia/Lord_Howe';
    const start = wallTimeToInstant('2026-04-05', 105, zone);

    expect(segmentMinutes(start, start + 25 * 60_000, '2026-04-05', zone)).toEqual({
      top: 105,
      bottom: 130,
    });
  });
});
