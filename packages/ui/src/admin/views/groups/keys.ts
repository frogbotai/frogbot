import type { Field } from 'payload';

import { getPath, toCellData } from '../cells.js';

/** One group from `POST /api/<slug>/aggregate` with a `count` value. */
export type GroupCountRow = {
  group: Record<string, unknown>;
  values: { count?: number };
};

/** A stable key for a group value, so `2` and `'2'` and two related collections never collide. */
export function getGroupKey(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'object') {
    const relationship = value as { id?: unknown; relationTo?: unknown; value?: unknown };
    if (relationship.relationTo && relationship.value !== undefined) {
      const relatedValue = relationship.value;
      const id =
        relatedValue && typeof relatedValue === 'object'
          ? (relatedValue as { id?: unknown }).id
          : relatedValue;

      return `relationship:${String(relationship.relationTo)}:${getGroupKey(id)}`;
    }

    if (relationship.id !== undefined) return `relationship:${getGroupKey(relationship.id)}`;
  }

  return `${typeof value}:${String(value)}`;
}

/** The key of the group a stored value lands in; `''` is the "No value" group. */
export function getGroupValueKey(value: unknown): string {
  const cell = toCellData(value);

  return cell === null || cell === undefined ? '' : getGroupKey(cell);
}

/** The column key of a configured `collapsed` value, typed by the group field: `'true'` on a checkbox is `true`. */
export function getCollapsedKey(field: Field, value: string): string {
  return field.type === 'checkbox' ? getGroupKey(value === 'true') : getGroupValueKey(value);
}

/** The view's `where` narrowed to one group; no value matches records without one. */
export function buildGroupWhere(
  where: unknown,
  groupBy: string,
  value: unknown,
): Record<string, unknown> {
  const group = {
    [groupBy]: value === null || value === undefined ? { exists: false } : { equals: value },
  };

  return where && typeof where === 'object' && Object.keys(where).length > 0
    ? { and: [where, group] }
    : group;
}

/** Maps aggregate rows to each group's count, keyed by `getGroupValueKey`. */
export function toGroupCounts(rows: GroupCountRow[], groupBy: string): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const { group, values } of rows) {
    const value = Object.prototype.hasOwnProperty.call(group, groupBy)
      ? group[groupBy]
      : getPath(group, groupBy);

    const key = getGroupValueKey(value);

    counts[key] = (counts[key] ?? 0) + (values.count ?? 0);
  }

  return counts;
}

/** Adds `delta` to one group's count, never below zero. */
export function adjustGroupCount(
  counts: Record<string, number>,
  key: string,
  delta: number,
): Record<string, number> {
  return { ...counts, [key]: Math.max(0, (counts[key] ?? 0) + delta) };
}

/**
 * The values a filter pins: each top-level `equals`, or `in` with one value, under the root, its
 * `and`, or an `or` with one branch (the filter bar's `{ or: [{ and: [...] }] }`). An `or` with
 * several branches pins nothing. A new record made under the filter takes these, so it
 * stays visible: filtered to project "Website", a new card gets project "Website".
 */
export function pinnedValues(where: unknown): Record<string, unknown> {
  const pinned: Record<string, unknown> = {};

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;

    for (const [key, condition] of Object.entries(node)) {
      if (key === 'and' || key === 'or') {
        if (Array.isArray(condition) && (key === 'and' || condition.length === 1)) {
          condition.forEach(walk);
        }

        continue;
      }

      if (!condition || typeof condition !== 'object') continue;

      const { equals, in: within } = condition as { equals?: unknown; in?: unknown };
      const list = typeof within === 'string' ? within.split(',') : within;

      if (equals !== undefined && equals !== null) pinned[key] = equals;
      else if (Array.isArray(list) && list.length === 1) pinned[key] = list[0];
    }
  };

  walk(where);

  return pinned;
}

/** Fixed option columns outside the board's configured range cannot hold records or accept drops. */
export function filterBoardColumns<T extends { value: unknown }>(
  columns: T[],
  groupBy: string,
  filter?: Record<string, unknown>,
): T[] {
  const condition = filter?.[groupBy] as { in?: unknown; equals?: unknown } | undefined;
  const within = condition?.in;
  const values =
    condition?.equals !== undefined
      ? [condition.equals]
      : typeof within === 'string'
        ? within.split(',')
        : within;

  if (!Array.isArray(values)) return columns;
  const allowed = new Set(values.map(getGroupKey));

  return columns.filter(({ value }) => allowed.has(getGroupKey(value)));
}
