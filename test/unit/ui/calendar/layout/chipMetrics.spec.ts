import { describe, expect, it } from 'vitest';

import {
  chipMetrics,
  minChipMinutes,
} from '../../../../../packages/ui/src/calendar/core/layout/chipMetrics';

const height = (minutes: number, hourPx = 48) => (minutes / 60) * hourPx;

describe('chipMetrics', () => {
  it.each([
    [15, 12, 1, true, 0],
    [30, 24, 1, true, 0],
    [45, 36, 1, false, 0],
    [60, 48, 1, false, 0],
    [90, 72, 3, false, 2],
    [120, 96, 4, false, 3],
  ])('sizes a %i-minute chip at 48 px an hour', (minutes, heightPx, lines, compact, fieldRows) => {
    expect(height(minutes)).toBe(heightPx);
    expect(chipMetrics(heightPx)).toEqual({ compact, fieldRows, lines });
  });

  it('turns compact below 48 px wide, whatever the height', () => {
    expect(chipMetrics(96, { widthPx: 47 })).toMatchObject({ compact: true, fieldRows: 0 });
    expect(chipMetrics(96, { widthPx: 48 })).toMatchObject({ compact: false, fieldRows: 3 });
  });

  it('collides chips at the 18 px minimum: 20 minutes at 48 px an hour', () => {
    expect(minChipMinutes(48)).toBe(20);
    expect(minChipMinutes(96)).toBe(10);
  });
});
