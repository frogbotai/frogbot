const SHORT = 14;

const LONG = 40;

/** How a table cell wraps, by its text: `short` stays on one line, `long` gets a wider minimum. */
export function cellSize(text: string): 'short' | 'long' | undefined {
  const length = text.trim().length;

  if (length >= LONG) return 'long';

  return length > 0 && length <= SHORT ? 'short' : undefined;
}

/** Sets `data-short` or `data-long` on a cell from its text. */
export function markCellSize(cell: HTMLElement): void {
  const size = cellSize(cell.textContent ?? '');

  cell.toggleAttribute('data-short', size === 'short');
  cell.toggleAttribute('data-long', size === 'long');
}

/**
 * Sets `data-more-start` and `data-more-end` on a scrolling table while columns are hidden past
 * that edge, so the edge fades. A table that fits gets neither.
 */
export function markOverflow(element: HTMLElement): void {
  const end = element.scrollWidth - element.clientWidth;

  element.toggleAttribute('data-more-start', end > 1 && element.scrollLeft > 1);
  element.toggleAttribute('data-more-end', end > 1 && element.scrollLeft < end - 1);
}
