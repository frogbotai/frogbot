import { rowRecordId } from '../../panel/recordSteps.js';

/**
 * Names a list row's link when it shows no text, so it stays visible and clickable. In the title
 * column it reads `Untitled - ID: <id>`. When the title column is hidden and the link sits in
 * another column, the record may well have a title, so it reads `ID: <id>` alone.
 */
export function markUntitled(row: HTMLTableRowElement, untitled: string) {
  const cell = row.querySelector<HTMLElement>('td[data-phone-title].cell--linked');
  const empty = cell?.querySelector<HTMLElement>(':scope > a .empty-cell');

  if (!cell || !empty) return;

  const id = rowRecordId(row);
  const name = cell.hasAttribute('data-title-cell') ? untitled : undefined;
  const label =
    [name, id === undefined ? undefined : `ID: ${id}`].filter(Boolean).join(' - ') || untitled;

  if (empty.dataset.untitled !== label) empty.dataset.untitled = label;
}
