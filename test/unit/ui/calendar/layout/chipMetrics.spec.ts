import { describe, expect, it } from 'vitest';

import {
  chipMetrics,
  type ChipMetricsConstants,
  minChipMinutes,
} from '../../../../../packages/ui/src/calendar/core/layout/chipMetrics';

const height = (minutes: number, hourPx = 48) => (minutes / 60) * hourPx;

describe('chipMetrics', () => {
  it.each([
    [15, 12, 18, -8, 1, true, 0],
    [30, 24, 22, 4, 1, true, 0],
    [45, 36, 34, 16, 1, false, 0],
    [60, 48, 46, 28, 1, false, 0],
    [90, 72, 70, 52, 3, false, 2],
    [120, 96, 94, 76, 4, false, 3],
  ])(
    'sizes a %i-minute chip at 48 px an hour',
    (minutes, heightPx, drawnPx, textSpace, lines, compact, fieldRows) => {
      expect(height(minutes)).toBe(heightPx);
      expect(chipMetrics(heightPx)).toEqual({ compact, drawnPx, fieldRows, lines, textSpace });
    },
  );

  it('matches the reference formula with the reference constants', () => {
    const reference: ChipMetricsConstants = {
      fieldLine: 13,
      marginBottom: 3,
      minHeight: 10,
      padBottom: 1,
      padTop: 1,
      timeLine: 11,
      timeMarginTop: 2,
      titleLine: 13,
    };

    const rows = [
      [5, 10, -12, 1, true],
      [15, 10, -4, 1, true],
      [30, 21, 8, 1, true],
      [45, 33, 20, 1, false],
      [60, 45, 32, 2, false],
      [90, 69, 56, 4, false],
    ] as const;

    for (const [minutes, drawnPx, textSpace, lines, compact] of rows) {
      expect(chipMetrics(height(minutes), { metrics: reference })).toMatchObject({
        compact,
        drawnPx,
        lines,
        textSpace,
      });
    }

    expect(minChipMinutes(48, reference)).toBe(8.75);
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
