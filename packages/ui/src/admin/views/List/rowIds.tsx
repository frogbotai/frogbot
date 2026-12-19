import { cloneElement, Fragment, isValidElement, type ReactNode } from 'react';

import { TitleLink } from './TitleLink.client.js';

type TableRow = Record<string, unknown> & { _id?: unknown; id?: unknown };

type TableColumn = {
  accessor?: string;
  active?: boolean;
  isLinkedColumn?: boolean;
  renderedCells?: ReactNode[];
};

type TableElementProps = {
  children?: ReactNode;
  columns?: TableColumn[];
  data?: TableRow[];
  navigationLabel?: string;
};

/** The list's title column and each row's edit URL, or `undefined` for a row with no link. */
export type TitleLinks = { accessor: string; href: (row: TableRow) => string | undefined };

function markCells(cells: ReactNode[], data: TableRow[]): ReactNode[] {
  return cells.map((cell, index) => (
    <Fragment key={index}>
      {cell}
      <span data-row-id={String(data[index]?.id ?? data[index]?._id)} hidden />
    </Fragment>
  ));
}

function linkCells(cells: ReactNode[], data: TableRow[], title: TitleLinks): ReactNode[] {
  return cells.map((cell, index) => {
    const row = data[index];
    const href = row ? title.href(row) : undefined;

    return href ? (
      <TitleLink href={href} key={index}>
        {cell}
      </TitleLink>
    ) : (
      cell
    );
  });
}

/**
 * Puts each row's id inside its first rendered cell. Payload's orderable table renders rows
 * without `data-id` and reorders them locally after a drag, so the cell is the only place the id
 * stays with its row. Payload links only the first column, so a `title` column further right gets
 * its own record link, which keeps the browser's new-tab clicks and link menu on the title. A
 * `navigationLabel` turns on Payload's keyboard grid, as Payload's own list does for tables that
 * aren't orderable. Children go back as arguments, not an array, so JSX children stay static and
 * need no keys.
 */
export function withRowIds(
  node: ReactNode,
  options: { navigationLabel?: string; title?: TitleLinks } = {},
): ReactNode {
  if (Array.isArray(node)) return node.map((child) => withRowIds(child, options));
  if (!isValidElement<TableElementProps>(node)) return node;

  const { children, columns, data } = node.props;
  const { navigationLabel, title } = options;

  if (Array.isArray(columns) && Array.isArray(data)) {
    const first = columns.findIndex(
      (column) => column.active && Array.isArray(column.renderedCells),
    );

    const mark = (column: TableColumn, index: number): TableColumn => {
      let cells = column.renderedCells;
      if (!cells) return column;

      if (title && column.active && !column.isLinkedColumn && column.accessor === title.accessor) {
        cells = linkCells(cells, data, title);
      }

      if (index === first) cells = markCells(cells, data);

      return cells === column.renderedCells ? column : { ...column, renderedCells: cells };
    };

    return first === -1
      ? node
      : cloneElement(node, {
          columns: columns.map(mark),
          ...(navigationLabel ? { navigationLabel } : {}),
        });
  }

  if (children === undefined) return node;

  const next = withRowIds(children, options);

  return Array.isArray(next) ? cloneElement(node, {}, ...next) : cloneElement(node, {}, next);
}
