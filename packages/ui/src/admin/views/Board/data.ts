import type { OrderableEndpointBody } from 'payload';

export function getBoardGroupBy(groupBy?: string): string | undefined {
  return groupBy?.replace(/^-/, '') || undefined;
}

export type SortRow = {
  direction: 'asc' | 'desc';
  field: string;
};

export function isBoardOrderField(field: string): boolean {
  return field.startsWith('_order');
}

export function parseSort(sort?: string | string[]): SortRow[] {
  return (Array.isArray(sort) ? sort.join(',') : (sort ?? ''))
    .split(',')
    .filter(Boolean)
    .map((value) => ({
      direction: value.startsWith('-') ? 'desc' : 'asc',
      field: value.replace(/^-/, ''),
    }));
}

/**
 * What a sorted board says while a card is dragged: "Sorted by Due date ↑", or "Sorted by 2
 * fields". `undefined` when nothing sorts it.
 */
export function describeBoardSort(
  rows: SortRow[],
  labelOf: (field: string) => string,
): string | undefined {
  const [first] = rows;
  if (!first) return undefined;
  if (rows.length > 1) return `Sorted by ${rows.length} fields`;

  return `Sorted by ${labelOf(first.field)} ${first.direction === 'desc' ? '↓' : '↑'}`;
}

export function serializeSort(rows: SortRow[]): string {
  return rows.map(({ direction, field }) => `${direction === 'desc' ? '-' : ''}${field}`).join(',');
}

export function syncSortRows(rows: SortRow[], sort?: string | string[]): SortRow[] {
  const nextRows = parseSort(sort);

  return serializeSort(rows.filter(({ field }) => field)) === serializeSort(nextRows)
    ? rows
    : [...nextRows, ...rows.filter(({ field }) => !field)];
}

/** The board's sort: the query's, else the view's `defaultSort`, else its manual order. */
export function resolveBoardSort({
  defaultSort,
  orderField,
  querySort,
}: {
  defaultSort?: string | string[];
  orderField?: string;
  querySort?: string | string[];
}): string | undefined {
  const sort = [querySort, defaultSort].find((value) => value?.length) ?? orderField;

  return Array.isArray(sort) ? sort.join(',') : sort;
}

export function buildBoardReorderBody({
  before,
  collectionSlug,
  orderField,
  rowId,
  target,
}: {
  before: boolean;
  collectionSlug: string;
  orderField: string;
  rowId: number | string;
  target: Record<string, unknown> & { id: number | string };
}): OrderableEndpointBody {
  return {
    collectionSlug,
    docsToMove: [String(rowId)],
    newKeyWillBe: before ? 'greater' : 'less',
    orderableFieldName: orderField,
    target: { id: String(target.id), key: String(target[orderField] ?? '') },
  };
}

/** Puts `row` right after the row with id `after`, or first when that row isn't there. */
export function placeAfter<T extends { id: number | string }>(
  rows: T[],
  row: T,
  after?: number | string,
): T[] {
  const rest = rows.filter((candidate) => candidate.id !== row.id);
  const index = after === undefined ? -1 : rest.findIndex((candidate) => candidate.id === after);

  return [...rest.slice(0, index + 1), row, ...rest.slice(index + 1)];
}

export function resolveBoardGroupBy({
  configuredGroupBy,
  hasQueryGroupBy,
  queryGroupBy,
}: {
  configuredGroupBy?: string;
  hasQueryGroupBy: boolean;
  queryGroupBy?: string;
}): string {
  if (hasQueryGroupBy) return queryGroupBy ?? '';

  return configuredGroupBy ?? '';
}

export type BoardPreferenceValue = {
  collapsed?: string[];
  hidden?: string[];
};

/**
 * Which columns are collapsed and hidden: the person's own choice once they've made one, else the
 * board's `collapsed` column keys.
 */
export function getBoardColumnState(
  value?: BoardPreferenceValue,
  defaultCollapsed: string[] = [],
): {
  collapsed: string[];
  hidden: string[];
} {
  const keys = (list: unknown) =>
    Array.isArray(list) ? list.filter((key): key is string => typeof key === 'string') : [];

  return {
    collapsed: Array.isArray(value?.collapsed) ? keys(value.collapsed) : defaultCollapsed,
    hidden: keys(value?.hidden),
  };
}

/**
 * Applies freshly fetched first pages of some board columns in one step. Rows the pages hold, and
 * rows still sitting in a refetched column, give way to the fresh docs; other columns are left
 * alone. The moved card is kept, after its column's fresh cards, when its column's first page
 * doesn't hold it, so a drop never hides a card. A card two pages hold, because a save landed
 * between their requests, is kept once: from the page whose column matches its group, and on a tie
 * from the one that matches the column it shows in now.
 */
export function mergeColumnPages<T extends { id: number | string }>({
  groupKey,
  movedId,
  pages,
  rows,
}: {
  groupKey: (row: T) => string;
  movedId?: number | string;
  pages: { docs: T[]; key: string }[];
  rows: T[];
}): T[] {
  const keys = new Set(pages.map(({ key }) => key));
  const shown = new Map(rows.map((row) => [String(row.id), groupKey(row)]));
  const rank = (doc: T, key: string) =>
    (groupKey(doc) === key ? 2 : 0) + (shown.get(String(doc.id)) === groupKey(doc) ? 1 : 0);

  const best = new Map<string, { doc: T; rank: number }>();

  pages.forEach(({ docs, key }) =>
    docs.forEach((doc) => {
      const held = best.get(String(doc.id));
      const next = rank(doc, key);

      if (!held || next > held.rank) best.set(String(doc.id), { doc, rank: next });
    }),
  );

  const fresh = pages.flatMap(({ docs }) =>
    docs.filter((doc) => best.get(String(doc.id))?.doc === doc),
  );

  const freshIds = new Set(fresh.map(({ id }) => String(id)));
  const isMoved = (row: T) => movedId !== undefined && String(row.id) === String(movedId);

  const others = rows.filter(
    (row) => !freshIds.has(String(row.id)) && !isMoved(row) && !keys.has(groupKey(row)),
  );

  const moved = rows.filter((row) => isMoved(row) && !freshIds.has(String(row.id)));

  return [...others, ...fresh, ...moved];
}
