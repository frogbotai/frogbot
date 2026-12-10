import { describe, expect, it } from 'vitest';

import {
  getUpcomingQuery,
  planTimelineFit,
} from '../../../packages/ui/src/admin/views/Timeline/fit.js';
import { getTimelineRange } from '../../../packages/ui/src/timeline/core.js';
import { fitRange, leadInDays, refitTimelineDate } from '../../../packages/ui/src/timeline/fit.js';

const today = '2026-12-07';
const task = (id: string, start: string, end?: string) => ({
  end: end ? `${end}T12:00:00.000Z` : undefined,
  id,
  start: `${start}T12:00:00.000Z`,
});

const dateOnly = { end: true, start: true };

describe('timeline fit', () => {
  it('keeps about 200px before the work', () => {
    expect(leadInDays(40)).toBe(5);
    expect(leadInDays(24)).toBe(9);
    expect(leadInDays(6)).toBe(34);
    expect(leadInDays(3)).toBe(67);
  });

  it('opens on today at week when nothing is upcoming', () => {
    expect(fitRange({ items: [], today })).toEqual({ date: '2026-11-28', mode: 'week' });
  });

  it('picks week for 5 items over 10 days, starting 9 days before the first', () => {
    const items = [1, 3, 5, 8, 10].map((day) =>
      task(String(day), `2026-12-${String(day + 8).padStart(2, '0')}`),
    );

    expect(fitRange({ dateOnly, items, today })).toEqual({ date: '2026-11-30', mode: 'week' });
  });

  it('measures the span as max(end) − min(start): 49 days × 24px is under 1200px, so week', () => {
    const items = [task('a', '2026-12-07', '2026-12-17'), task('b', '2026-12-27', '2027-01-25')];

    expect(fitRange({ dateOnly, items, today }).mode).toBe('week');
  });

  it('picks month for work over 80 days', () => {
    const items = [task('a', '2026-12-10', '2027-01-10'), task('b', '2027-02-01', '2027-02-27')];

    expect(fitRange({ dateOnly, items, today })).toEqual({ date: '2026-11-06', mode: 'month' });
  });

  it('picks quarter for work over 300 days, and the widest given mode past that', () => {
    const items = [task('a', '2026-12-10'), task('b', '2027-10-01')];

    expect(fitRange({ dateOnly, items, today }).mode).toBe('quarter');
    expect(fitRange({ dateOnly, items, modes: ['day', 'week', 'month'], today }).mode).toBe(
      'month',
    );
  });

  it('never picks day, even for work over 3 days', () => {
    const items = [task('a', '2026-12-08'), task('b', '2026-12-10')];

    expect(fitRange({ dateOnly, items, today }).mode).toBe('week');
    expect(fitRange({ dateOnly, items, modes: ['day'], today }).mode).toBe('day');
  });

  it('ignores past-only items and looks at the next five', () => {
    const items = [
      task('past', '2026-10-01', '2026-10-05'),
      ...[10, 11, 12, 13, 14].map((day) => task(String(day), `2026-12-${day}`)),
      task('far', '2027-12-01'),
    ];

    expect(fitRange({ dateOnly, items, today })).toEqual({ date: '2026-12-01', mode: 'week' });
  });

  it('starts from today when the first upcoming item began before it', () => {
    const items = [task('a', '2026-11-20', '2026-12-12')];

    expect(fitRange({ dateOnly, items, today }).date).toBe('2026-11-28');
  });

  it('opens two March tasks at week around March', () => {
    const items = [task('a', '2027-03-08'), task('b', '2027-03-12')];

    expect(fitRange({ dateOnly, items, today })).toEqual({ date: '2027-02-27', mode: 'week' });
  });

  it('fits every loaded item, past ones too, when not limited to upcoming', () => {
    const items = [task('a', '2026-10-01', '2026-10-05')];

    expect(fitRange({ dateOnly, items, today, upcoming: false })).toEqual({
      date: '2026-09-22',
      mode: 'week',
    });
  });

  it('keeps a given mode and fits only the day', () => {
    const items = [task('a', '2026-12-10'), task('b', '2027-03-01')];

    expect(fitRange({ dateOnly, items, mode: 'day', today })).toEqual({
      date: '2026-12-05',
      mode: 'day',
    });
  });
});

describe('timeline fit on open', () => {
  const modes = ['day', 'week', 'month'] as const;

  it('fits mode and date for a fresh visit', () => {
    expect(planTimelineFit({ defaultMode: 'auto', modes: [...modes] })).toEqual({
      date: true,
      mode: true,
    });
  });

  it('skips the mode fit for a URL or saved mode, or a fixed default', () => {
    expect(planTimelineFit({ defaultMode: 'auto', modes: [...modes], queryMode: 'week' })).toEqual({
      date: true,
      mode: false,
    });
    expect(
      planTimelineFit({ defaultMode: 'auto', modes: [...modes], preferenceMode: 'month' }),
    ).toEqual({ date: true, mode: false });
    expect(planTimelineFit({ defaultMode: 'week', modes: [...modes] })).toEqual({
      date: true,
      mode: false,
    });
  });

  it('fits nothing when the URL or the last visit has both', () => {
    expect(
      planTimelineFit({
        defaultMode: 'auto',
        modes: [...modes],
        preferenceDate: '2026-12-01',
        queryMode: 'month',
      }),
    ).toEqual({ date: false, mode: false });
  });

  it('still fits the mode when the saved one is no longer offered', () => {
    expect(
      planTimelineFit({ defaultMode: 'auto', modes: [...modes], preferenceMode: 'quarter' }).mode,
    ).toBe(true);
  });

  it('asks for the next five records that end today or later, with the view filter', () => {
    expect(
      getUpcomingQuery({ end: 'due', filter: { done: { equals: false } }, start: 'start', today }),
    ).toEqual({
      depth: 0,
      limit: 5,
      select: { due: true, start: true },
      sort: 'start',
      where: {
        and: [
          { done: { equals: false } },
          {
            or: [
              { due: { greater_than_equal: '2026-12-07T00:00:00.000Z' } },
              {
                and: [
                  { due: { exists: false } },
                  { start: { greater_than_equal: '2026-12-07T00:00:00.000Z' } },
                ],
              },
            ],
          },
        ],
      },
    });
  });
});

describe('timeline fit on a phone (314)', () => {
  it.each(['week', 'month'] as const)(
    'a record starting today is on the 7-day day track when the server fitted at %s',
    (fitted) => {
      const day = '2026-12-09';
      const items = [
        { end: '2026-12-11T17:00:00.000Z', id: 'a', start: '2026-12-09T17:00:00.000Z' },
      ];

      const { date } = fitRange({ items, mode: fitted, today: day });
      const phone = refitTimelineDate({ compact: true, date, fitted, mode: 'day' });

      expect(getTimelineRange({ compact: true, date: phone, mode: 'day' }).days).toContain(day);
    },
  );

  it('centres the first upcoming record on the day track', () => {
    const items = [task('a', '2026-12-20', '2026-12-22')];
    const { date } = fitRange({ dateOnly, items, mode: 'week', today });

    expect(refitTimelineDate({ compact: true, date, fitted: 'week', mode: 'day' })).toBe(
      '2026-12-17',
    );
  });
});
