import { afterEach, describe, expect, it } from 'vitest';

import { pairRange } from '../../../../../../packages/ui/src/admin/views/panel/pairRange.js';

const local = (date: Date | null | undefined) =>
  date
    ? `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
    : date;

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
});

describe('pairRange across zones', () => {
  const zone = process.env.TZ;

  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it('moves the end by whole days across a DST change, keeping its time of day', () => {
    process.env.TZ = 'America/New_York';
    const pair = pairRange({
      changed: 'start',
      end: new Date(2026, 2, 10, 9),
      previous: new Date(2026, 2, 1, 9),
      start: new Date(2026, 2, 12, 9),
    });

    expect(local(pair.end)).toBe('2026-3-21 9:00');
  });
});
