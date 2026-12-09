import './ListSkeleton.css';

import { Skeleton } from '../../../components/skeleton.js';

export type ListSkeletonProps = {
  /** The column headers, such as the view's `defaultFields` labels; one wide column when left out. */
  columns?: string[];
  /** Whether to draw the header row. @default true */
  header?: boolean;
  /** The row height step the rows take. @default 'default' */
  rowHeight?: string;
  rows: number;
};

const BAR_WIDTHS = ['72%', '48%', '60%', '36%', '54%', '66%', '42%', '58%'];

/**
 * Placeholder rows in the list's own table markup, so they take the grid's row height and column
 * look: 8 while a list opens, 3 under a group that expands, none under an empty list's header.
 */
export function ListSkeleton({
  columns,
  header = true,
  rowHeight = 'default',
  rows,
}: ListSkeletonProps) {
  const cells = columns?.length ? columns : [''];

  return (
    <div
      aria-hidden={rows > 0 ? true : undefined}
      className="fb-list-grid fb-list-skeleton"
      data-row-height={rowHeight}
    >
      <div className="table">
        <table cellPadding={0} cellSpacing={0}>
          {header && columns?.length ? (
            <thead>
              <tr>
                {columns.map((label, index) => (
                  <th key={index}>
                    <span className="fb-list-skeleton__label">{label}</span>
                  </th>
                ))}
              </tr>
            </thead>
          ) : null}
          {rows > 0 ? (
            <tbody>
              {Array.from({ length: rows }, (_, row) => (
                <tr key={row}>
                  {cells.map((_, column) => (
                    <td key={column}>
                      <Skeleton
                        className="fb-list-skeleton__bar"
                        style={{ width: BAR_WIDTHS[(row + column) % BAR_WIDTHS.length] }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ) : null}
        </table>
      </div>
    </div>
  );
}
