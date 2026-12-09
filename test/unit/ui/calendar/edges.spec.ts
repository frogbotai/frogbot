import { describe, expect, it } from 'vitest';

import {
  barDays,
  dayRangeLabel,
  resizeDays,
} from '../../../../packages/ui/src/calendar/core/gesture.js';
import {
  edgeScrollDelta,
  edgeScrollSpeed,
} from '../../../../packages/ui/src/calendar/useEdgeAutoScroll.js';

const box = { bottom: 600, left: 0, right: 800, top: 100 };

describe('edge auto-scroll speed (§9)', () => {
  it('does not scroll 15 px from the top before the pointer travels toward it', () => {
    expect(edgeScrollSpeed({ distance: 15, travelledToward: 0 })).toBe(0);
  });

  it('scrolls 14 px a frame 8 px from the bottom after 200 px of travel', () => {
    expect(edgeScrollSpeed({ distance: 8, travelledToward: 200 })).toBe(14);
  });

  it('scrolls at most 18 px a frame at the very edge and never outside the 32 px zone', () => {
    expect(edgeScrollSpeed({ distance: 0, travelledToward: 40 })).toBe(18);
    expect(edgeScrollSpeed({ distance: 32, travelledToward: 400 })).toBe(0);
  });

  it('needs 20 px of travel toward the edge', () => {
    expect(edgeScrollSpeed({ distance: 4, travelledToward: 19 })).toBe(0);
    expect(edgeScrollSpeed({ distance: 4, travelledToward: 20 })).toBe(16);
  });

  it('scrolls down near the bottom and up near the top', () => {
    expect(edgeScrollDelta(box, { x: 10, y: 300 }, { x: 10, y: 592 })).toBe(14);
    expect(edgeScrollDelta(box, { x: 10, y: 300 }, { x: 10, y: 108 })).toBe(-14);
  });

  it('never scrolls up while the pointer is above the scroller, over the all-day row', () => {
    expect(edgeScrollDelta(box, { x: 10, y: 300 }, { x: 10, y: 80 })).toBe(0);
  });

  it('keeps scrolling down at full speed past the bottom', () => {
    expect(edgeScrollDelta(box, { x: 10, y: 300 }, { x: 10, y: 640 })).toBe(18);
  });
});

describe('resizeDays (128)', () => {
  const timed = { end: '2026-12-10T05:00:00.000Z', start: '2026-12-07T05:00:00.000Z' };

  it('stretches a date-only bar by its end and saves noon UTC', () => {
    expect(
      resizeDays({
        dateOnly: true,
        day: '2026-12-11',
        edge: 'end',
        endDateOnly: true,
        event: { end: '2026-12-09T12:00:00.000Z', start: '2026-12-07T12:00:00.000Z' },
        timeZone: 'America/New_York',
      }),
    ).toEqual({ end: '2026-12-11T12:00:00.000Z', start: '2026-12-07T12:00:00.000Z' });
  });

  it('keeps a timed bar time of day and counts midnight ends as the day before', () => {
    expect(
      resizeDays({ day: '2026-12-11', edge: 'end', event: timed, timeZone: 'America/New_York' }),
    ).toEqual({ end: '2026-12-12T05:00:00.000Z', start: timed.start });

    expect(
      resizeDays({ day: '2026-12-05', edge: 'start', event: timed, timeZone: 'America/New_York' }),
    ).toEqual({ end: timed.end, start: '2026-12-05T05:00:00.000Z' });
  });

  it('keeps the wall time across a DST weekend', () => {
    expect(
      resizeDays({
        day: '2026-11-02',
        edge: 'end',
        event: { end: '2026-10-31T13:00:00.000Z', start: '2026-10-30T13:00:00.000Z' },
        timeZone: 'America/New_York',
      }).end,
    ).toBe('2026-11-02T14:00:00.000Z');
  });

  it('clamps an end dragged past the start to one day, never swapping', () => {
    expect(
      resizeDays({ day: '2026-12-01', edge: 'end', event: timed, timeZone: 'America/New_York' }),
    ).toEqual({ end: '2026-12-08T05:00:00.000Z', start: timed.start });

    expect(
      resizeDays({ day: '2026-12-20', edge: 'start', event: timed, timeZone: 'America/New_York' }),
    ).toEqual({ end: timed.end, start: '2026-12-09T05:00:00.000Z' });
  });

  it('keeps a one-day timed bar whose end time is before its start time the right way round', () => {
    const late = { end: '2026-12-09T15:00:00.000Z', start: '2026-12-07T20:00:00.000Z' };

    expect(
      resizeDays({ day: '2026-12-07', edge: 'end', event: late, timeZone: 'America/New_York' }),
    ).toEqual({ end: '2026-12-08T05:00:00.000Z', start: late.start });

    expect(
      resizeDays({ day: '2026-12-09', edge: 'start', event: late, timeZone: 'America/New_York' }),
    ).toEqual({ end: late.end, start: '2026-12-09T05:00:00.000Z' });
  });

  describe('date-only floor (128 rules 3 and 4)', () => {
    const bar = { end: '2026-12-09T12:00:00.000Z', start: '2026-12-07T12:00:00.000Z' };
    const options = { dateOnly: true, endDateOnly: true, timeZone: 'America/New_York' };

    it('drags the right end onto the start day to a 1-day bar at noon UTC', () => {
      const next = resizeDays({ ...options, day: '2026-12-07', edge: 'end', event: bar });

      expect(next).toEqual({ end: '2026-12-07T12:00:00.000Z', start: bar.start });
      expect(barDays(next, options)).toEqual(['2026-12-07', '2026-12-07']);
    });

    it('clamps the right end dragged past the start day to a 1-day bar at noon UTC', () => {
      expect(resizeDays({ ...options, day: '2026-12-01', edge: 'end', event: bar })).toEqual({
        end: '2026-12-07T12:00:00.000Z',
        start: bar.start,
      });
    });

    it('leaves a 1-day bar unchanged when its end is dropped on its own day', () => {
      const single = { end: '2026-12-07T12:00:00.000Z', start: '2026-12-07T12:00:00.000Z' };

      expect(resizeDays({ ...options, day: '2026-12-07', edge: 'end', event: single })).toEqual(
        single,
      );
    });

    it('clamps the left end dragged past the right end to a 1-day bar at noon UTC', () => {
      expect(resizeDays({ ...options, day: '2026-12-20', edge: 'start', event: bar })).toEqual({
        end: bar.end,
        start: '2026-12-09T12:00:00.000Z',
      });
    });
  });

  it('reads the days a bar covers', () => {
    expect(barDays(timed, { timeZone: 'America/New_York' })).toEqual(['2026-12-07', '2026-12-09']);
  });
});

describe('dayRangeLabel', () => {
  it('names the range and its day count', () => {
    expect(dayRangeLabel('2026-12-07', '2026-12-11', 'en-US')).toBe('Dec 7 – 11 · 5 days');
    expect(dayRangeLabel('2026-12-30', '2027-01-02', 'en-US')).toBe(
      'Dec 30, 2026 – Jan 2, 2027 · 4 days',
    );
    expect(dayRangeLabel('2026-12-07', '2026-12-07', 'en-US')).toBe('Dec 7 · 1 day');
  });
});
