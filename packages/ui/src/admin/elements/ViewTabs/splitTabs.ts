/** What {@link splitTabs} needs to know about the tab row. */
export type SplitTabsInput = {
  /** The index of the active tab, or -1 when none is active. */
  activeIndex: number;
  /** The row's width. */
  available: number;
  /** The space between two tabs. */
  gap: number;
  /** The width of the `N more` tab. */
  moreWidth: number;
  /** Each tab's own width, in the row's order. */
  widths: number[];
};

/**
 * Which tabs fit in the row and which go into the `More` menu. Tabs keep their order and fill the
 * row from the start, so the last ones (Trash and the hierarchy tab come last) overflow first. The
 * active tab always stays in the row: when it would overflow, it takes the last place that fits.
 */
export function splitTabs({ activeIndex, available, gap, moreWidth, widths }: SplitTabsInput): {
  hidden: number[];
  shown: number[];
} {
  const all = widths.map((_, index) => index);
  const width = (indexes: number[]) =>
    indexes.reduce((sum, index) => sum + widths[index], 0) + gap * Math.max(indexes.length - 1, 0);

  if (width(all) <= available) return { hidden: [], shown: all };

  const room = available - moreWidth - gap;
  const shown: number[] = [];

  for (const index of all) {
    if (width([...shown, index]) > room) break;
    shown.push(index);
  }

  if (activeIndex >= 0 && !shown.includes(activeIndex)) {
    while (shown.length && width([...shown, activeIndex]) > room) shown.pop();

    shown.push(activeIndex);
  }

  return { hidden: all.filter((index) => !shown.includes(index)), shown };
}
