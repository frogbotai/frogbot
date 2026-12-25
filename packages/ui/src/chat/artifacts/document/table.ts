import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  type MultilineElementTransformer,
  type TextMatchTransformer,
  type Transformer,
} from '@lexical/markdown';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  TableCellHeaderStates,
  TableCellNode,
  TableNode,
  TableRowNode,
} from '@lexical/table';
import {
  $createLineBreakNode,
  $getState,
  $isLineBreakNode,
  $setState,
  createState,
  type LexicalNode,
  LineBreakNode,
} from 'lexical';

const TABLE_ROW = /^\|(.+)\|\s*$/;
const TABLE_DIVIDER = /^\|(?:\s*:?-+:?\s*\|)+\s*$/;

const alignState = createState('gfmAlign', {
  parse: (value) =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [],
});

/**
 * A line break inside a table cell, written as `<br>` because a GFM row is one line. Only table
 * cells use it, and Lexical leaves code spans alone. A `<br>` after an odd number of backslashes is
 * escaped and stays text; after an even number it is a break, as in CommonMark. No other HTML is
 * read.
 */
export const CELL_BREAK: TextMatchTransformer = {
  dependencies: [LineBreakNode],
  type: 'text-match',
  importRegExp: /(?<!(?:^|[^\\])(?:\\\\)*\\)<br\s*\/?>/i,
  regExp: /<br\s*\/?>$/i,
  export: (node) => ($isLineBreakNode(node) ? '<br>' : null),
  replace: (textNode) => {
    textNode.replace($createLineBreakNode());
  },
};

/** A table's column alignments as written in its divider row, such as `:---`, by column. */
export function $getAligns(table: TableNode): readonly string[] {
  return $getState(table, alignState);
}

/** Sets a table's column alignments, by column. */
export function $setAligns(table: TableNode, aligns: readonly string[]): void {
  $setState(table, alignState, [...aligns]);
}

/** A row's cells, split on pipes that aren't escaped, with `\|` turned back into `|`. */
export function splitCells(row: string): string[] {
  const inner = row.trim().replace(/^\|/, '').replace(/\|$/, '');

  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

function cellMarkdown(cell: TableCellNode, transformers: readonly Transformer[]): string {
  return $convertToMarkdownString([CELL_BREAK, ...transformers], cell)
    .replace(/\n\n/g, '<br>')
    .replace(/\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function $tableRow(line: string, header: boolean, transformers: readonly Transformer[]) {
  const row = $createTableRowNode();

  for (const text of splitCells(line)) {
    const cell = $createTableCellNode(
      header ? TableCellHeaderStates.ROW : TableCellHeaderStates.NO_STATUS,
    );

    $convertFromMarkdownString(text, [CELL_BREAK, ...transformers], cell);
    row.append(cell);
  }

  return row;
}

/**
 * A GFM table transformer that reads and writes cells with `transformers`, so inline marks and
 * links work inside cells. A table starts only where the second line is a divider row with as many
 * cells as the first, as in GFM; it runs until the first line that isn't a row. Pipes inside a
 * cell are written escaped, line breaks as `<br>`, and the first row is always the header, so the
 * divider row follows it. `transformers` is a function because the table is itself in the list its
 * cells use.
 */
export function tableTransformer(
  transformers: () => readonly Transformer[],
): MultilineElementTransformer {
  return {
    dependencies: [TableNode, TableRowNode, TableCellNode],
    type: 'multiline-element',
    regExpStart: TABLE_ROW,
    handleImportAfterStartMatch: ({ lines, rootNode, startLineIndex }) => {
      const header = lines[startLineIndex] ?? '';
      const divider = lines[startLineIndex + 1] ?? '';

      if (
        !TABLE_DIVIDER.test(divider) ||
        splitCells(divider).length !== splitCells(header).length
      ) {
        return null;
      }

      let end = startLineIndex + 2;

      while (end < lines.length && TABLE_ROW.test(lines[end] ?? '')) end += 1;

      const table = $createTableNode();

      $setAligns(
        table,
        splitCells(divider).map((cell) => cell.replace(/\s+/g, '')),
      );

      table.append($tableRow(header, true, transformers()));

      for (const line of lines.slice(startLineIndex + 2, end)) {
        table.append($tableRow(line, false, transformers()));
      }

      rootNode.append(table);

      return [true, end - 1];
    },
    replace: () => false,
    export: (node: LexicalNode) => {
      if (!$isTableNode(node)) return null;

      const lines: string[] = [];

      for (const [index, row] of node.getChildren().filter($isTableRowNode).entries()) {
        const cells = row.getChildren().filter($isTableCellNode);

        lines.push(`| ${cells.map((cell) => cellMarkdown(cell, transformers())).join(' | ')} |`);

        if (index === 0) {
          const aligns = $getAligns(node);

          lines.push(`| ${cells.map((_, column) => aligns[column] ?? '---').join(' | ')} |`);
        }
      }

      return lines.join('\n');
    },
  };
}
