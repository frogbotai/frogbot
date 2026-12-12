import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  type ElementTransformer,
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
  type ElementNode,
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
 * cells use it, and Lexical leaves code spans and an escaped `\<br>` alone, so no other HTML is
 * read.
 */
export const CELL_BREAK: TextMatchTransformer = {
  dependencies: [LineBreakNode],
  type: 'text-match',
  importRegExp: /(?<!\\)<br\s*\/?>/i,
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
    .replace(/\n{2,}/g, '<br>')
    .replace(/\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

/**
 * A GFM table transformer that reads and writes cells with `transformers`, so inline marks and
 * links work inside cells. Pipes inside a cell are written escaped, line breaks as `<br>`, and the
 * first row is always the header, so the divider row follows it.
 */
export function tableTransformer(transformers: () => readonly Transformer[]): ElementTransformer {
  return {
    dependencies: [TableNode, TableRowNode, TableCellNode],
    type: 'element',
    regExp: TABLE_ROW,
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
    replace: (parent: ElementNode, _children: LexicalNode[], match: string[]) => {
      const previous = parent.getPreviousSibling();
      const table = $isTableNode(previous) ? previous : undefined;

      if (TABLE_DIVIDER.test(match[0] ?? '')) {
        const header = table?.getLastChild();

        if (!$isTableRowNode(header) || !table) return false;

        $setAligns(
          table,
          splitCells(match[0] ?? '').map((cell) => cell.replace(/\s+/g, '')),
        );

        for (const cell of header.getChildren()) {
          if ($isTableCellNode(cell)) {
            cell.setHeaderStyles(TableCellHeaderStates.ROW, TableCellHeaderStates.ROW);
          }
        }

        parent.remove();

        return;
      }

      const row = $createTableRowNode();

      for (const text of splitCells(match[0] ?? '')) {
        const cell = $createTableCellNode(TableCellHeaderStates.NO_STATUS);

        $convertFromMarkdownString(text, [CELL_BREAK, ...transformers()], cell);
        row.append(cell);
      }

      if (table) {
        table.append(row);
        parent.remove();

        return;
      }

      const created = $createTableNode();

      created.append(row);
      parent.replace(created);
    },
  };
}
