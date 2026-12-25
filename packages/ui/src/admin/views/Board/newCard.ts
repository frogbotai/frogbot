import { getTranslation } from '@payloadcms/translations';
import type { ClientField } from 'payload';

import { resolveFieldAtPath } from '../fieldPath.js';
import { pinnedValues } from '../groups/keys.js';
import { describeBoardSort, parseSort } from './data.js';
import type { BoardInlineAdd } from './inlineAdd.js';

const SYSTEM = new Set(['createdAt', 'id', 'updatedAt']);

/** One nested object from flat dot-path values: `{ 'meta.owner': 1 }` becomes `{ meta: { owner: 1 } }`. */
export function nestValues(values: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [path, value] of Object.entries(values)) {
    const keys = path.split('.');
    let node = result;

    for (const key of keys.slice(0, -1)) {
      const next = node[key];

      node[key] = next && typeof next === 'object' ? next : {};
      node = node[key] as Record<string, unknown>;
    }

    node[keys.at(-1) ?? path] = value;
  }

  return result;
}

/**
 * A new card's document: the filter's pinned values, then the picked ones, then the column's
 * value, which wins, and the title. One nesting, so `meta.owner` survives a `meta.status` group.
 */
export function newCardData({
  groupBy,
  pinned,
  title,
  titleField,
  value,
  values,
}: {
  groupBy: string;
  pinned: Record<string, unknown>;
  title?: string;
  titleField: string;
  value: unknown;
  values: Record<string, unknown>;
}): Record<string, unknown> {
  return nestValues({
    ...pinned,
    ...values,
    [groupBy]: value ?? null,
    ...(title === undefined ? {} : { [titleField]: title }),
  });
}

/**
 * The values a filter pins for a new card, by dot path, from the view's own filter and then the
 * person's. Only the collection's own fields count: not `id` or timestamps, and not a related
 * document's field (`project.name`). A number id from the URL becomes a number for a relationship.
 */
export function pinnedCardValues(
  fields: ClientField[],
  filters: unknown[],
): Record<string, unknown> {
  const pinned: Record<string, unknown> = Object.assign({}, ...filters.map(pinnedValues));

  for (const [path, value] of Object.entries(pinned)) {
    const field = resolveFieldAtPath(fields, path)?.field;

    if (!field || SYSTEM.has(path)) delete pinned[path];
    else if (field.type === 'relationship' && typeof value === 'string' && /^\d+$/.test(value)) {
      pinned[path] = Number(value);
    }
  }

  return pinned;
}

/**
 * How "+ Add" makes a card under the current filter: inline when every required field the filter
 * doesn't fill has a picker (`pickers`), otherwise through the form.
 */
export function planNewCard(
  inlineAdd: BoardInlineAdd,
  pinned: Record<string, unknown>,
): { inline: boolean; pickers: string[] } {
  const missing = inlineAdd.required.filter(({ path }) => pinned[path] === undefined);

  return {
    inline: inlineAdd.inline && missing.every(({ pickable }) => pickable),
    pickers: missing.map(({ path }) => path),
  };
}

/** Whether a picked value counts as set. */
export function isSet(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

/**
 * The group field's label ("Status", for "Status is required") and the no-value column's name:
 * the field's `admin.placeholder` ("No assignee"), else "Uncategorized".
 */
export function groupLabels(
  fields: ClientField[],
  groupBy: string,
  i18n: Parameters<typeof getTranslation>[1],
): { groupLabel: string; noValueLabel: string } {
  const field = resolveFieldAtPath(fields, groupBy)?.field;
  const label = (value: unknown, fallback: string) => {
    const text = value ? getTranslation(value as string, i18n) : undefined;

    return typeof text === 'string' && text ? text : fallback;
  };

  return {
    groupLabel: label(field && 'label' in field ? field.label : undefined, groupBy),
    noValueLabel: label(
      field?.admin && 'placeholder' in field.admin ? field.admin.placeholder : undefined,
      'Uncategorized',
    ),
  };
}

/** "Sorted by Due date ↑" for a board sorted by a field, or `undefined` for one sorted by hand. */
export function boardSortLabel(
  fields: ClientField[],
  sort: string | string[] | undefined,
  i18n: Parameters<typeof getTranslation>[1],
): string | undefined {
  return describeBoardSort(parseSort(sort), (path) => {
    const field = resolveFieldAtPath(fields, path)?.field;
    const label =
      field && 'label' in field && field.label
        ? getTranslation(field.label as string, i18n)
        : undefined;

    return typeof label === 'string' && label ? label : path;
  });
}
