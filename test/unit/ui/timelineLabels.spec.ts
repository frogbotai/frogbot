import { describe, expect, it } from 'vitest';

import { getTimelineRange, type TimelineItem } from '../../../packages/ui/src/timeline/core.js';
import {
  footprintPx,
  isLabelOutside,
  labelWidth,
  measureTitle,
  minBarWidth,
} from '../../../packages/ui/src/timeline/labels.js';
import { layoutTimelineBands } from '../../../packages/ui/src/timeline/useTimelineLayout.js';

describe('timeline labels', () => {
  it('keeps a title inside when it fits or the bar is 48px wide inside', () => {
    expect(isLabelOutside(200, 120)).toBe(false);
    expect(isLabelOutside(62, 300)).toBe(false);
    expect(isLabelOutside(40, 100)).toBe(true);
    expect(isLabelOutside(40, 20)).toBe(false);
  });

  it('reserves the bar, a gap, the title up to 180px and padding when the label goes outside', () => {
    expect(footprintPx(200, 120)).toBe(200);
    expect(footprintPx(20, 100)).toBe(20 + 6 + 100 + 8);
    expect(footprintPx(20, 400)).toBe(20 + 6 + 180 + 8);
  });

  it('clamps a label to its room and hides it at 28px or less, never at 0px', () => {
    expect(labelWidth(100, 500, 500)).toBe(100);
    expect(labelWidth(400, 500, 500)).toBe(180);
    expect(labelWidth(100, 60, 500)).toBe(60);
    expect(labelWidth(100, 500, 40)).toBe(40);
    expect(labelWidth(100, 28, 500)).toBe(0);
    expect(labelWidth(100, 0, 500)).toBe(0);
    expect(labelWidth(20, 500, 500)).toBe(0);
  });

  it('draws a one-day chip one day wide, and an 8px marker on tiny days', () => {
    expect(minBarWidth('week', 24)).toBe(20);
    expect(minBarWidth('day', 72)).toBe(24);
    expect(minBarWidth('month', 12)).toBe(8);
    expect(minBarWidth('month', 6)).toBe(8);
    expect(minBarWidth('month', 6, 3)).toBe(2);
  });

  for (const [mode, dayWidth] of [
    ['day', 72],
    ['week', 24],
    ['month', 12],
  ] as const) {
    it(`keeps a one-day chip inside its day column at ${mode}, on the range's last day too`, () => {
      const range = getTimelineRange({ date: '2026-12-08', scale: mode, timeZone: 'UTC' });

      for (const day of ['2026-12-09', range.days.at(-1) as string]) {
        const index = range.days.indexOf(day);
        const at = `${day}T12:00:00.000Z`;
        const layout = layoutTimelineBands({
          bands: [{ key: 'a' }],
          dateOnly: {},
          dayWidth,
          font: '500 12px sans-serif',
          getBand: () => 'a',
          getLabel: (item: TimelineItem & { title: string }) => item.title,
          hasAside: false,
          items: [{ end: at, id: day, start: at, title: 'Team lunch' }],
          mode,
          ordered: false,
          range,
        });

        const [bar] = layout.get('a')?.bars ?? [];

        expect(bar?.left).toBeGreaterThanOrEqual(index * dayWidth);
        expect((bar?.left ?? 0) + (bar?.width ?? 0)).toBeLessThanOrEqual((index + 1) * dayWidth);
      }
    });
  }

  it('measures a title once and estimates without a canvas', () => {
    const first = measureTitle('Team lunch', '500 12px sans-serif');

    expect(first).toBeGreaterThan(0);
    expect(measureTitle('Team lunch', '500 12px sans-serif')).toBe(first);
    expect(measureTitle('Team lunch and more', '500 12px sans-serif')).toBeGreaterThan(first);
  });
});
