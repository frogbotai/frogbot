import { rowRecordId } from '../../panel/recordSteps.js';

/**
 * Names a list row's link when it shows no text, a title of only spaces included, so it stays
 * visible and clickable. In the title column, first or not, it reads `Untitled - ID: <id>`.
 * When the title column is hidden and the link sits in another column, the record may well have
 * a title, so it reads `ID: <id>` alone. The label goes on the link's `data-untitled`, which the
 * list's CSS draws.
 */
export function markUntitled(row: HTMLTableRowElement, untitled: string) {
  const cell = row.querySelector<HTMLElement>(
    'td[data-phone-title]:is(.cell--linked, [data-title-cell])',
  );

  const link = cell?.querySelector<HTMLAnchorElement>(':scope > a');

  if (!cell || !link) return;

  const blank =
    link.querySelector('.empty-cell') !== null ||
    (!link.textContent?.trim() && !link.querySelector('img, svg, input'));

  if (!blank) {
    delete link.dataset.untitled;

    return;
  }

  const id = rowRecordId(row);
  const name = cell.hasAttribute('data-title-cell') ? untitled : undefined;
  const label =
    [name, id === undefined ? undefined : `ID: ${id}`].filter(Boolean).join(' - ') || untitled;

  if (link.dataset.untitled !== label) link.dataset.untitled = label;
}
