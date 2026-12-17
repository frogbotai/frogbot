import { columnSelector } from './grid.js';

const tables = '.table:not(.table--drag-preview)';

function contentBox(node: Node): DOMRect | undefined {
  if (node instanceof Text) {
    if (!node.data.trim()) return undefined;

    const range = document.createRange();

    range.selectNodeContents(node);

    return range.getBoundingClientRect();
  }

  if (!(node instanceof Element) || node.getClientRects().length === 0) return undefined;
  if (['absolute', 'fixed'].includes(getComputedStyle(node).position)) return undefined;

  return node.getBoundingClientRect();
}

function cellWidth(cell: HTMLTableCellElement): number {
  const boxes = Array.from(cell.childNodes).flatMap((node) => contentBox(node) ?? []);
  const style = getComputedStyle(cell);
  const frame = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] as const;
  const edges = frame.reduce((sum, side) => sum + (Number.parseFloat(style[side]) || 0), 0);

  if (!boxes.length) return edges;

  return (
    Math.max(...boxes.map((box) => box.right)) - Math.min(...boxes.map((box) => box.left)) + edges
  );
}

/**
 * The one-line width of a column's header, loaded cells and summary total in every table of the
 * grid, in pixels. Cells still loading or being edited, and a summary with no total, are skipped. `data-fitting` lifts the column's caps
 * while it reads and is removed before returning, so nothing paints in between.
 */
export function measureColumn(grid: HTMLElement, accessor: string): number[] {
  const match = `:is(${columnSelector(accessor)})`;
  const cells = Array.from(
    grid.querySelectorAll<HTMLTableCellElement>(
      ['thead th', 'tbody td', 'tfoot.fb-list-summary td']
        .map((cell) => `${tables} ${cell}${match}`)
        .join(','),
    ),
  ).filter(
    (cell) =>
      !cell.hasAttribute('data-cell-editing') &&
      !cell.querySelector('.fb-relationship-cell__shimmer, .fb-list-summary__button--empty'),
  );

  grid.setAttribute('data-fitting', '');
  cells.forEach((cell) => cell.setAttribute('data-fit', ''));

  try {
    return cells.map(cellWidth);
  } finally {
    cells.forEach((cell) => cell.removeAttribute('data-fit'));
    grid.removeAttribute('data-fitting');
  }
}
