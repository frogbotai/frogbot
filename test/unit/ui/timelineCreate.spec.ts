import { describe, expect, it } from 'vitest';

import { getTimelineRange, MODE_SPEC, modeLength } from '../../../packages/ui/src/timeline/core.js';
import {
  CREATE_DAYS,
  createSpan,
  createTimelineRange,
  formatSpan,
} from '../../../packages/ui/src/timeline/create.js';

describe('timeline create (310)', () => {
  it('a click covers Asana’s lengths: day 1, week 5, month 5, quarter 15 days', () => {
    expect(CREATE_DAYS).toEqual({ day: 1, month: 5, quarter: 15, week: 5 });
    expect(createSpan(3, undefined, 'week', 56)).toEqual({ first: 3, last: 7 });
    expect(createSpan(3, undefined, 'quarter', 365)).toEqual({ first: 3, last: 17 });
    expect(createSpan(3, undefined, 'day', 21)).toEqual({ first: 3, last: 3 });
  });

  it('keeps the default length at the range’s end, and a drag covers its days either way', () => {
    expect(createSpan(54, undefined, 'week', 56)).toEqual({ first: 54, last: 58 });
    expect(createSpan(9, 7, 'week', 56)).toEqual({ first: 7, last: 9 });
  });

  it('saves date-only fields at 12:00 UTC and zoned dates at local noon', () => {
    const range = getTimelineRange({
      date: '2026-12-06',
      mode: 'week',
      timeZone: 'America/New_York',
    });

    expect(createTimelineRange({ first: 1, last: 3 }, range, { end: true, start: true })).toEqual({
      end: '2026-12-09T12:00:00.000Z',
      start: '2026-12-07T12:00:00.000Z',
    });
    expect(createTimelineRange({ first: 1, last: 1 }, range)).toEqual({
      end: '2026-12-07T17:00:00.000Z',
      start: '2026-12-07T17:00:00.000Z',
    });
  });

  it('names a span as a date range', () => {
    const range = getTimelineRange({ date: '2026-12-06', mode: 'week' });

    expect(formatSpan({ first: 1, last: 5 }, range)).toBe('Dec 7 – Dec 11');
    expect(formatSpan({ first: 2, last: 2 }, range)).toBe('Dec 8');
  });
});

describe('timeline phone range (314)', () => {
  it('a phone shows one week at Day, and every other mode as on wider screens', () => {
    expect(getTimelineRange({ compact: true, date: '2026-12-06', mode: 'day' }).days).toHaveLength(
      7,
    );
    expect(getTimelineRange({ date: '2026-12-06', mode: 'day' }).days).toHaveLength(21);
    expect(modeLength('week', true)).toEqual(MODE_SPEC.week.length);
  });
});
