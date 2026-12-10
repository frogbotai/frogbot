import { describe, expect, it } from 'vitest';

import { splitTabs } from '../../../../../packages/ui/src/admin/elements/ViewTabs/splitTabs.js';

const widths = [60, 70, 80, 90, 100, 110];

describe('splitTabs', () => {
  it('shows every tab when they all fit, with no More tab', () => {
    expect(splitTabs({ activeIndex: 0, available: 1000, gap: 20, moreWidth: 80, widths })).toEqual({
      hidden: [],
      shown: [0, 1, 2, 3, 4, 5],
    });
  });

  it('fills the row from the start and leaves room for the More tab', () => {
    expect(splitTabs({ activeIndex: 1, available: 400, gap: 20, moreWidth: 80, widths })).toEqual({
      hidden: [3, 4, 5],
      shown: [0, 1, 2],
    });
  });

  it('keeps an overflowing active tab in the row, in the last place that fits', () => {
    expect(splitTabs({ activeIndex: 5, available: 400, gap: 20, moreWidth: 80, widths })).toEqual({
      hidden: [2, 3, 4],
      shown: [0, 1, 5],
    });
  });

  it('drops as many tabs as the active one needs', () => {
    expect(
      splitTabs({ activeIndex: 2, available: 300, gap: 20, moreWidth: 80, widths: [90, 90, 180] }),
    ).toEqual({ hidden: [0, 1], shown: [2] });
  });

  it('shows the active tab even when nothing else fits', () => {
    expect(splitTabs({ activeIndex: 3, available: 100, gap: 20, moreWidth: 80, widths })).toEqual({
      hidden: [0, 1, 2, 4, 5],
      shown: [3],
    });
  });

  it('works with no active tab, as on the Trash page before its tab is measured', () => {
    expect(splitTabs({ activeIndex: -1, available: 250, gap: 20, moreWidth: 80, widths })).toEqual({
      hidden: [2, 3, 4, 5],
      shown: [0, 1],
    });
  });
});
