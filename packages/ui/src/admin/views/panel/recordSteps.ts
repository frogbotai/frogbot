const RECORDS = '.table tbody > tr, [data-record-id]';
const UNLOADED = '[data-rows-pending]';

/** The record id of a list row, from its `data-id` or the hidden id cell. */
export function rowRecordId(row: HTMLElement): string | undefined {
  return row.dataset.id ?? row.querySelector<HTMLElement>('[data-row-id]')?.dataset.rowId;
}

/**
 * The ids of the records a view shows, once each, in the order it shows them: list rows top to
 * bottom, board columns left to right and their cards top to bottom. A view whose DOM order isn't
 * its reading order, such as the calendar, sets `data-record-order` on each record. Records
 * inside `skip`, the panel itself, don't count. An empty id stands for records still to load, so
 * a step onto them waits instead of skipping them.
 */
export function viewRecordIds(view: Element, skip?: Element | null): string[] {
  const orders = new Map<string | symbol, number>();

  for (const element of view.querySelectorAll<HTMLElement>(`${RECORDS}, ${UNLOADED}`)) {
    if (skip?.contains(element)) continue;
    const id = element.matches(UNLOADED)
      ? Symbol('unloaded')
      : (element.dataset.recordId ?? rowRecordId(element));

    if (!id || orders.has(id)) continue;

    const order = Number(element.dataset.recordOrder);

    orders.set(id, Number.isFinite(order) && element.dataset.recordOrder ? order : orders.size);
  }

  return [...orders].sort((a, b) => a[1] - b[1]).map(([id]) => (typeof id === 'string' ? id : ''));
}

/** The element of the record `id` in the view, outside `skip`: its card, chip, bar or list row. */
export function findRecord(
  view: Element,
  id: string,
  skip?: Element | null,
): HTMLElement | undefined {
  for (const element of view.querySelectorAll<HTMLElement>(RECORDS)) {
    if (skip?.contains(element)) continue;
    if ((element.dataset.recordId ?? rowRecordId(element)) === id) return element;
  }
}

function scrollToElement(element: HTMLElement) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  element.scrollIntoView?.({
    behavior: reduced ? 'auto' : 'smooth',
    block: 'nearest',
    inline: 'nearest',
  });
}

/**
 * Scrolls the record `id` into view within its own scroll area, smoothly unless reduced motion is
 * set. Returns whether the view shows it.
 */
export function revealRecord(view: Element, id: string, skip?: Element | null): boolean {
  const element = findRecord(view, id, skip);
  if (!element) return false;

  scrollToElement(element);

  return true;
}

/**
 * Scrolls the records still to load that a step from `current` lands on into view, so they load.
 * When the view doesn't show `current`, `1` gives the first of them and `-1` the last.
 */
export function revealUnloaded({
  current,
  skip,
  step,
  view,
}: {
  current: string;
  skip?: Element | null;
  step: 1 | -1;
  view: Element;
}): void {
  const from = findRecord(view, current, skip);
  const side = step === 1 ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
  const unloaded = [...view.querySelectorAll<HTMLElement>(UNLOADED)].filter(
    (element) =>
      !skip?.contains(element) && (!from || from.compareDocumentPosition(element) & side),
  );

  const element = unloaded.at(step === 1 ? 0 : -1);

  if (element) scrollToElement(element);
}

/**
 * The record after (`1`) or before (`-1`) `current`, none at either end. When the view doesn't
 * show `current`, such as a deleted record, `1` gives the first record and `-1` the last.
 */
export function adjacentRecord(ids: string[], current: string, step: 1 | -1): string | undefined {
  const index = ids.indexOf(current);

  if (index === -1) return step === 1 ? ids[0] : ids.at(-1);

  return ids[index + step];
}

/**
 * The title the view shows for the record `id`: its element's `data-record-title`, the text of a
 * `[data-record-title]` inside it, or a list row's `useAsTitle` cell. Empty when the view doesn't
 * show it.
 */
export function viewRecordTitle(
  view: Element,
  id: string,
  { skip, titleField }: { skip?: Element | null; titleField?: string } = {},
): string {
  const element = findRecord(view, id, skip);
  if (!element) return '';

  const cell = titleField ? `.cell-${CSS.escape(titleField.replace(/\./g, '__'))}` : undefined;
  const title =
    element.dataset.recordTitle ||
    element.querySelector<HTMLElement>('[data-record-title]')?.textContent ||
    (cell ? element.querySelector<HTMLElement>(cell)?.textContent : undefined);

  return title?.trim() ?? '';
}
