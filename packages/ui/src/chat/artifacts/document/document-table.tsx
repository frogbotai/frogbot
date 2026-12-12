'use client';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $deleteTableColumnAtSelection,
  $deleteTableRowAtSelection,
  $findCellNode,
  $findTableNode,
  $getTableColumnIndexFromTableCellNode,
  $insertTableColumnAtSelection,
  $insertTableRowAtSelection,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  $isTableSelection,
  INSERT_TABLE_COMMAND,
  TableCellHeaderStates,
  type TableCellNode,
  TableNode,
} from '@lexical/table';
import { mergeRegister } from '@lexical/utils';
import {
  $createParagraphNode,
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  COMMAND_PRIORITY_CRITICAL,
  INSERT_PARAGRAPH_COMMAND,
  KEY_TAB_COMMAND,
  type LexicalEditor,
  type NodeKey,
} from 'lexical';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../components/dropdown-menu.js';
import MoreHorizontalIcon from '../../../icons/icons/MoreHorizontalIcon.js';
import PlusSignIcon from '../../../icons/icons/PlusSignIcon.js';
import { markCellSize, markOverflow } from '../../table-layout.js';
import { $getAligns, $setAligns } from './table.js';

const baseClass = 'fb-document-table';
const ROW = TableCellHeaderStates.ROW;
const BOTH = TableCellHeaderStates.BOTH;

const HIDE_DELAY = 150;

/**
 * Inserts a 3 × 3 table with a header row through Lexical's `INSERT_TABLE_COMMAND`, after the
 * selection's block, or in place of the empty line the caret is on. The command alone would split
 * the line at the caret, leave the empty line behind and add one after a table at the end, which
 * would save as stray blank lines, so the caret moves to the block's end first and empty lines go.
 */
export function insertTable(editor: LexicalEditor): void {
  editor.update(() => {
    const selection = $getSelection();

    if (!$isRangeSelection(selection) || $findTableNode(selection.anchor.getNode())) return;

    const anchor = selection.anchor.getNode();
    const top = anchor.getKey() === 'root' ? undefined : anchor.getTopLevelElement();

    const before = new Set($getRoot().getChildrenKeys());

    top?.selectEnd();

    editor.dispatchCommand(INSERT_TABLE_COMMAND, {
      rows: '3',
      columns: '3',
      includeHeaders: { rows: true, columns: false },
    });

    const added = $getRoot()
      .getChildren()
      .filter((node) => !before.has(node.getKey()));

    const table = added.find($isTableNode);

    for (const node of added) {
      if ($isParagraphNode(node) && node.isEmpty()) node.remove();
    }

    if ($isParagraphNode(top) && top.isEmpty()) top.remove();
    table?.getFirstDescendant()?.selectStart();
  });
}

function $keepHeaderRow(table: TableNode): void {
  for (const [index, row] of table.getChildren().filter($isTableRowNode).entries()) {
    for (const cell of row.getChildren().filter($isTableCellNode)) {
      const wanted = index === 0 ? ROW : TableCellHeaderStates.NO_STATUS;

      if (cell.getHeaderStyles() !== wanted) cell.setHeaderStyles(wanted, BOTH);
    }
  }
}

function $cellAtSelection(): TableCellNode | null {
  const selection = $getSelection();

  if (!$isRangeSelection(selection) && !$isTableSelection(selection)) return null;

  return $findCellNode(selection.anchor.getNode());
}

function $selectedColumns(): [number, number] | undefined {
  const selection = $getSelection();

  if (!$isRangeSelection(selection) && !$isTableSelection(selection)) return undefined;

  const ends = [selection.anchor, selection.focus]
    .map((point) => $findCellNode(point.getNode()))
    .filter((cell) => cell !== null)
    .map($getTableColumnIndexFromTableCellNode);

  return ends.length ? [Math.min(...ends), Math.max(...ends)] : undefined;
}

function $columnCount(table: TableNode): number {
  const first = table.getFirstChild();

  return $isTableRowNode(first) ? first.getChildrenSize() : 0;
}

function $alignsOf(table: TableNode, count: number): string[] {
  const aligns = $getAligns(table);

  return Array.from({ length: count }, (_, column) => aligns[column] ?? '---');
}

function $insertColumn(after: boolean): void {
  const columns = $selectedColumns();
  const cell = $cellAtSelection();
  const table = cell && $findTableNode(cell);

  if (!columns || !table) return;

  const at = after ? columns[1] + 1 : columns[0];
  const aligns = $alignsOf(table, $columnCount(table));

  $insertTableColumnAtSelection(after);
  aligns.splice(at, 0, '---');
  $setAligns(table, aligns);
}

function $deleteColumns(): void {
  const columns = $selectedColumns();
  const cell = $cellAtSelection();
  const table = cell && $findTableNode(cell);

  if (!columns || !table) return;

  const aligns = $alignsOf(table, $columnCount(table));

  $deleteTableColumnAtSelection();
  aligns.splice(columns[0], columns[1] - columns[0] + 1);
  if (table.isAttached()) $setAligns(table, aligns);
}

function $deleteTable(): void {
  const cell = $cellAtSelection();
  const table = cell && $findTableNode(cell);

  if (!table) return;

  const next = table.getNextSibling();
  const previous = table.getPreviousSibling();

  if (next) next.selectStart();
  else if (previous) previous.selectEnd();
  else table.insertAfter($createParagraphNode()).selectStart();

  table.remove();
}

function $lastCell(cell: TableCellNode): boolean {
  const row = cell.getParent();
  const table = row && $findTableNode(row);

  return Boolean(row && table && row.is(table.getLastChild()) && cell.is(row.getLastChild()));
}

const ACTIONS: readonly (readonly { label: string; run: () => void }[])[] = [
  [
    { label: 'Insert row above', run: () => $insertTableRowAtSelection(false) },
    { label: 'Insert row below', run: () => $insertTableRowAtSelection(true) },
  ],
  [
    { label: 'Insert column left', run: () => $insertColumn(false) },
    { label: 'Insert column right', run: () => $insertColumn(true) },
  ],
  [
    { label: 'Delete row', run: $deleteTableRowAtSelection },
    { label: 'Delete column', run: $deleteColumns },
    { label: 'Delete table', run: $deleteTable },
  ],
];

type Spot = { top: number; left: number };

type Hover = {
  table: NodeKey;
  row?: Spot & { width: number };
  column?: Spot & { height: number };
};

function frameOf(editor: LexicalEditor): HTMLElement | undefined {
  return editor.getRootElement()?.parentElement ?? undefined;
}

function spotIn(frame: HTMLElement, rect: DOMRect): Spot {
  const origin = frame.getBoundingClientRect();

  return { top: rect.top - origin.top, left: rect.left - origin.left };
}

function alignOf(token: string | undefined): 'center' | 'right' | undefined {
  const value = token?.trim() ?? '';

  if (value.endsWith(':')) return value.startsWith(':') ? 'center' : 'right';

  return undefined;
}

const BREAKOUT_REM = 50;

function layoutTables(editor: LexicalEditor): void {
  const root = editor.getRootElement();
  const frame = frameOf(editor);

  if (!root || !frame) return;

  const frameStyle = getComputedStyle(frame);
  const room =
    frame.clientWidth - parseFloat(frameStyle.paddingLeft) - parseFloat(frameStyle.paddingRight);

  const cap =
    BREAKOUT_REM * parseFloat(getComputedStyle(root.ownerDocument.documentElement).fontSize);

  for (const table of root.querySelectorAll<HTMLTableElement>('table')) {
    const aligns = editor.read(() => {
      const node = $getNearestNodeFromDOMNode(table);

      return $isTableNode(node) ? $getAligns(node) : [];
    });

    for (const row of table.rows) {
      for (const cell of row.cells) {
        const align = alignOf(aligns[cell.cellIndex]);

        if (align) cell.dataset.align = align;
        else delete cell.dataset.align;
        markCellSize(cell);
      }
    }

    const column = table.parentElement?.clientWidth ?? room;

    table.style.setProperty('--fb-table-width', 'none');
    const natural = table.offsetWidth;
    const width = Math.min(natural, room, cap);

    if (natural > column && width > column) {
      table.style.setProperty('--fb-table-width', `${width}px`);
      table.dataset.wide = '';
    } else {
      table.style.removeProperty('--fb-table-width');
      delete table.dataset.wide;
    }

    markOverflow(table);
  }
}

function cellElement(editor: LexicalEditor, target: EventTarget | null): HTMLElement | undefined {
  const root = editor.getRootElement();
  const cell = target instanceof Element ? target.closest<HTMLElement>('td, th') : null;

  return cell && root?.contains(cell) ? cell : undefined;
}

function $tableAt(element: HTMLElement): TableNode | null {
  const node = $getNearestNodeFromDOMNode(element);

  return node && $findTableNode(node);
}

/**
 * Table editing in the document: a cell menu (the ••• button on the selected cell, a right-click on
 * a cell, or Shift+F10) to insert and delete rows and columns, add buttons on hover at the last row
 * and column, and Tab in the last cell to add a row. Column edits keep the alignment row in step,
 * and the first row stays the one header row.
 */
export function DocumentTableTools() {
  const [editor] = useLexicalComposerContext();
  const [cell, setCell] = useState<Spot>();
  const [menu, setMenu] = useState(false);
  const [hover, setHover] = useState<Hover>();
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const keepHover = useCallback(() => clearTimeout(hideTimer.current), []);

  const hideHover = useCallback(() => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setHover(undefined), HIDE_DELAY);
  }, []);

  useEffect(() => keepHover, [keepHover]);

  const locate = useCallback(() => {
    const frame = frameOf(editor);
    const key = editor.read(() => $cellAtSelection()?.getKey());
    const element = key ? editor.getElementByKey(key) : null;

    if (!frame || !element || !editor.isEditable()) {
      setCell(undefined);

      return undefined;
    }

    const rect = element.getBoundingClientRect();
    const visible = element.closest('table')?.getBoundingClientRect() ?? rect;
    const spot = spotIn(frame, rect);
    const right = Math.min(Math.max(rect.right, visible.left + 32), visible.right);
    const next = { top: spot.top, left: spot.left + (right - rect.left) };

    setCell(next);

    return next;
  }, [editor]);

  useEffect(
    () =>
      mergeRegister(
        editor.registerNodeTransform(TableNode, $keepHeaderRow),
        editor.registerUpdateListener(() => {
          layoutTables(editor);
          locate();
        }),
        editor.registerCommand(
          KEY_TAB_COMMAND,
          (event) => {
            const selection = $getSelection();
            const current = $cellAtSelection();

            if (event.shiftKey || !$isRangeSelection(selection) || !selection.isCollapsed()) {
              return false;
            }

            if (!current || !$lastCell(current)) return false;

            event.preventDefault();
            $insertTableRowAtSelection(true);

            const added = current.getParent()?.getNextSibling();

            if ($isTableRowNode(added)) added.selectStart();

            return true;
          },
          COMMAND_PRIORITY_CRITICAL,
        ),
        editor.registerCommand(
          INSERT_PARAGRAPH_COMMAND,
          () => {
            const selection = $getSelection();

            if (!$isRangeSelection(selection) || !$cellAtSelection()) return false;

            selection.insertLineBreak();

            return true;
          },
          COMMAND_PRIORITY_CRITICAL,
        ),
      ),
    [editor, locate],
  );

  useEffect(() => {
    const root = editor.getRootElement();

    if (!root) return;

    const openAt = (element: HTMLElement) => {
      editor.update(
        () => {
          const node = $getNearestNodeFromDOMNode(element);
          const target = node && ($isTableCellNode(node) ? node : $findCellNode(node));

          if (target && !$cellAtSelection()?.is(target)) target.selectStart();
        },
        { discrete: true },
      );

      if (locate()) setMenu(true);
    };

    const context = (event: MouseEvent) => {
      const element = cellElement(editor, event.target);

      if (!element || !editor.isEditable()) return;

      event.preventDefault();

      if (!(event.buttons & 2)) {
        openAt(element);

        return;
      }

      window.addEventListener('mouseup', () => openAt(element), { capture: true, once: true });
    };

    const key = (event: KeyboardEvent) => {
      if (event.key !== 'F10' || !event.shiftKey) return;

      const key = editor.read(() => $cellAtSelection()?.getKey());
      const element = key ? editor.getElementByKey(key) : null;

      if (!element) return;

      event.preventDefault();
      openAt(element);
    };

    const move = (event: MouseEvent) => {
      const frame = frameOf(editor);
      const element = cellElement(editor, event.target);
      const table = element?.closest('table');

      const key = table && editor.read(() => $tableAt(table)?.getKey());

      if (!frame || !element || !table || !key || !editor.isEditable()) {
        hideHover();

        return;
      }

      keepHover();

      const last = (node: Element | null | undefined) => !node?.nextElementSibling;
      const box = table.getBoundingClientRect();
      const spot = spotIn(frame, box);
      const next: Hover = {
        table: key,
        ...(last(element.parentElement)
          ? { row: { top: spot.top + box.height, left: spot.left, width: box.width } }
          : {}),
        ...(last(element)
          ? { column: { top: spot.top, left: spot.left + box.width, height: box.height } }
          : {}),
      };

      setHover((shown) => (JSON.stringify(shown) === JSON.stringify(next) ? shown : next));
    };

    const leave = (event: MouseEvent) => {
      const to = event.relatedTarget;

      if (to instanceof Element && to.closest(`.${baseClass}__add`)) keepHover();
      else hideHover();
    };

    let width = -1;

    const reflow = () => {
      const next = frameOf(editor)?.clientWidth ?? 0;

      if (next === width) return;

      width = next;
      layoutTables(editor);
      setHover(undefined);
      locate();
    };

    const scroll = (event: Event) => {
      if (!(event.target instanceof HTMLTableElement)) return;

      markOverflow(event.target);
      setHover(undefined);
      locate();
    };

    const frame = frameOf(editor);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(reflow);

    if (frame) observer?.observe(frame);
    layoutTables(editor);

    root.addEventListener('scroll', scroll, true);
    root.addEventListener('contextmenu', context);
    root.addEventListener('keydown', key);
    root.addEventListener('mousemove', move);
    root.addEventListener('mouseleave', leave);

    return () => {
      observer?.disconnect();
      root.removeEventListener('scroll', scroll, true);
      root.removeEventListener('contextmenu', context);
      root.removeEventListener('keydown', key);
      root.removeEventListener('mousemove', move);
      root.removeEventListener('mouseleave', leave);
    };
  }, [editor, locate, keepHover, hideHover]);

  const run = (action: () => void) => {
    editor.update(action);
    editor.focus();
  };

  const add = (key: NodeKey, row: boolean) => {
    keepHover();
    setHover(undefined);

    editor.update(() => {
      const table = $getNodeByKey(key);
      const edge = $isTableNode(table)
        ? row
          ? table.getLastChild()
          : table.getFirstChild()
        : null;

      const last = $isTableRowNode(edge) ? edge.getLastChild() : null;

      if (!$isTableCellNode(last)) return;

      last.selectEnd();
      if (row) $insertTableRowAtSelection(true);
      else $insertColumn(true);
    });

    editor.focus();
  };

  return (
    <>
      {cell ? (
        <DropdownMenu
          onOpenChange={(open) => {
            setMenu(open);
            if (!open) editor.focus();
          }}
          open={menu}
        >
          <DropdownMenuTrigger
            aria-label="Table actions"
            className={`${baseClass}__menu fb-slide-none`}
            style={{ top: cell.top, left: cell.left }}
            title="Table actions"
          >
            <MoreHorizontalIcon aria-hidden size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
            {ACTIONS.map((group, index) => [
              index > 0 ? <DropdownMenuSeparator key={`separator-${index}`} /> : null,
              ...group.map(({ label, run: action }) => (
                <DropdownMenuItem key={label} onSelect={() => run(action)}>
                  {label}
                </DropdownMenuItem>
              )),
            ])}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {hover?.row ? (
        <button
          aria-label="Add row"
          className={`${baseClass}__add ${baseClass}__add--row fb-slide-none`}
          onClick={() => add(hover.table, true)}
          onMouseEnter={keepHover}
          onMouseLeave={hideHover}
          style={{ top: hover.row.top, left: hover.row.left, width: hover.row.width }}
          title="Add row"
          type="button"
        >
          <PlusSignIcon aria-hidden size={12} />
        </button>
      ) : null}
      {hover?.column ? (
        <button
          aria-label="Add column"
          className={`${baseClass}__add ${baseClass}__add--column fb-slide-none`}
          onClick={() => add(hover.table, false)}
          onMouseEnter={keepHover}
          onMouseLeave={hideHover}
          style={{ top: hover.column.top, left: hover.column.left, height: hover.column.height }}
          title="Add column"
          type="button"
        >
          <PlusSignIcon aria-hidden size={12} />
        </button>
      ) : null}
    </>
  );
}
