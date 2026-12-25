import { getTranslation } from '@payloadcms/translations';
import type { ClientField } from 'payload';

import { fieldLabel } from '../../fields/fieldLabel.js';
import { mergePaths, setPath } from '../cells.js';
import { parseSort } from '../controls/sort.js';
import { resolveFieldAtPath, resolveSortField } from '../fieldPath.js';
import { pinnedValues } from '../groups/keys.js';
import type { InlineAddPick } from '../inlineAdd/InlineAddPicker.client.js';
import { describeBoardSort } from './data.js';
import type { BoardInlineAdd } from './inlineAdd.js';

const SYSTEM = new Set(['createdAt', 'id', 'updatedAt']);

type I18n = Parameters<typeof getTranslation>[1];

/**
 * A new card's document: the filter's pinned values, then the picked ones, then the column's
 * value, which wins, and the title. One nesting, so `meta.owner` survives a `meta.status` group.
 */
export function newCardData({
  groupBy,
  picks,
  pinned,
  title,
  titleField,
  value,
}: {
  groupBy: string;
  picks: Record<string, InlineAddPick>;
  pinned: Record<string, unknown>;
  title?: string;
  titleField: string;
  value: unknown;
}): Record<string, unknown> {
  const byPath = {
    ...pinned,
    ...Object.fromEntries(Object.entries(picks).map(([path, pick]) => [path, pick.value])),
    [groupBy]: value ?? null,
    ...(title === undefined ? {} : { [titleField]: title }),
  };

  return mergePaths(...Object.entries(byPath).map(([path, item]) => setPath(path, item)));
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

/** What a card says when it is saved without a required field: "Choose a project", "Add a code". */
export function missingFieldText(field: ClientField, path: string, i18n: I18n): string {
  const label = fieldLabel(field, path, i18n).toLowerCase();
  const verb = ['radio', 'relationship', 'select'].includes(field.type) ? 'Choose' : 'Add';

  return `${verb} ${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label}`;
}

/**
 * The group field's label ("Status", for "Status is required") and the no-value column's name:
 * the field's `admin.placeholder` ("No assignee"), else "Uncategorized".
 */
export function groupLabels(
  fields: ClientField[],
  groupBy: string,
  i18n: I18n,
): { groupLabel: string; noValueLabel: string } {
  const field = resolveFieldAtPath(fields, groupBy)?.field;
  const placeholder =
    field?.admin && 'placeholder' in field.admin ? (field.admin.placeholder as string) : undefined;

  return {
    groupLabel: fieldLabel(field, groupBy, i18n),
    noValueLabel: placeholder ? getTranslation(placeholder, i18n) : 'Uncategorized',
  };
}

/** "Sorted by Due date ↑" for a board sorted by a field, or `undefined` for one sorted by hand. */
export function boardSortLabel(
  fields: ClientField[],
  sort: string | string[] | undefined,
  i18n: I18n,
): string | undefined {
  return describeBoardSort(parseSort(sort), (path) =>
    fieldLabel(resolveSortField(fields, path), path, i18n),
  );
}
