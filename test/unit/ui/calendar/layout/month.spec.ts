import { describe, expect, it } from 'vitest';

import {
  layoutWeekRow,
  packRows,
} from '../../../../../packages/ui/src/calendar/core/layout/allDay';
import {
  MONTH_SLOT_METRICS,
  monthSlots,
} from '../../../../../packages/ui/src/calendar/core/layout/month';

const NOTION = { bottomPad: 8, dateHeader: 24, pitch: 21 };

describe('monthSlots', () => {
  it.each([
    [120, 4],
    [100, 3],
    [76, 2],
    [40, 1],
  ])('fits %i px of Notion cell into %i slots', (cell, slots) => {
    expect(monthSlots(cell, NOTION)).toBe(slots);
  });

  it.each([
    [112, 3],
    [140, 5],
    [160, 6],
    [30, 1],
  ])('fits %i px of FrogBot cell into %i slots', (cell, slots) => {
    expect(monthSlots(cell, MONTH_SLOT_METRICS)).toBe(slots);
  });

  it.each([
    [120, 4, 4, 0],
    [120, 6, 3, 3],
    [50, 2, 0, 2],
  ])(
    'runs the §4 table: a %i px cell with %i items shows %i and "+%i more"',
    (cell, count, shown, more) => {
      const items = Array.from({ length: count }, (_, index) => ({
        first: 2,
        id: `i${index}`,
        last: 2,
      }));

      const layout = layoutWeekRow(items, packRows(items), {
        cap: monthSlots(cell, NOTION),
        weekStart: 0,
      });

      expect(layout.bars).toHaveLength(shown);
      expect(layout.more[0]?.ids.length ?? 0).toBe(more);
    },
  );

  it('shows at least 4 of 5 single-day items in a 140 px cell', () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ first: 3, id, last: 3 }));
    const layout = layoutWeekRow(items, packRows(items), { cap: monthSlots(140), weekStart: 0 });

    expect(layout.bars).toHaveLength(5);
    expect(layout.more).toEqual([]);
  });

  it('turns the last slot into "+N more" when a day overflows', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ first: 3, id, last: 3 }));
    const layout = layoutWeekRow(items, packRows(items), { cap: monthSlots(140), weekStart: 0 });

    expect(layout.bars).toHaveLength(4);
    expect(layout.more).toEqual([{ col: 3, ids: ['e', 'f', 'g'], row: 4 }]);
  });
});
