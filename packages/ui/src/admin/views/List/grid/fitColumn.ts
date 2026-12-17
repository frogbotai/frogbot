import { RELATIONSHIP_LOAD_EVENT } from '../../../fields/RelationshipCell/index.client.js';
import { columnSelector } from './grid.js';

const tables = '.table:not(.table--drag-preview)';
const shimmer = '.fb-relationship-cell__shimmer';

function columnCells(grid: HTMLElement, accessor: string): HTMLTableCellElement[] {
  const match = `:is(${columnSelector(accessor)})`;

  return Array.from(
    grid.querySelectorAll<HTMLTableCellElement>(
      ['thead th', 'tbody td', 'tfoot.fb-list-summary td']
        .map((cell) => `${tables} ${cell}${match}`)
        .join(','),
    ),
  );
}

/**
 * Asks the column's relationship cells that haven't loaded, including those below the fold, to
 * load now, and resolves once they have rendered their values, or after `timeout` ms.
 */
export function loadColumn(grid: HTMLElement, accessor: string, timeout = 10_000): Promise<void> {
  const waiting = columnCells(grid, accessor).flatMap((cell) =>
    Array.from(cell.querySelectorAll<HTMLElement>('.fb-relationship-cell')).filter((value) =>
      value.querySelector(shimmer),
    ),
  );

  const loaded = () =>
    waiting.every((value) => !value.isConnected || !value.querySelector(shimmer));

  if (!waiting.length) return Promise.resolve();

  return new Promise((resolve) => {
    const done = () => {
      observer.disconnect();
      clearTimeout(timer);
      resolve();
    };

    const observer = new MutationObserver(() => {
      if (loaded()) done();
    });

    const timer = setTimeout(done, timeout);

    observer.observe(grid, { childList: true, subtree: true });
    waiting.forEach((value) => value.dispatchEvent(new Event(RELATIONSHIP_LOAD_EVENT)));
  });
}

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
 * grid, in pixels. Cells still loading or being edited, and a summary with no total, are skipped:
 * {@link loadColumn} first. `data-fitting` lifts the column's caps while it reads and is removed
 * before returning, so nothing paints in between.
 */
export function measureColumn(grid: HTMLElement, accessor: string): number[] {
  const cells = columnCells(grid, accessor).filter(
    (cell) =>
      !cell.hasAttribute('data-cell-editing') &&
      !cell.querySelector(`${shimmer}, .fb-list-summary__button--empty`),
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
