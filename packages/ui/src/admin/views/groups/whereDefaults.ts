import type { Where } from 'payload';

import { setPath } from '../cells.js';
import { mergePatch } from '../records/saveQueue.js';

/** How a new record may take a value at a path; `undefined` when it can't, such as without create access. */
export type WhereDefaultField = { hasMany: boolean } | undefined;

type Condition = [path: string, value: unknown];

function usable(path: string, operators: unknown): Condition | undefined {
  if (!operators || typeof operators !== 'object' || Array.isArray(operators)) return undefined;

  const { equals, in: within } = operators as { equals?: unknown; in?: unknown };

  if (equals !== undefined && equals !== null && typeof equals !== 'object') return [path, equals];

  const list = typeof within === 'string' ? within.split(',') : within;

  if (Array.isArray(list) && list.length === 1 && list[0] !== null && typeof list[0] !== 'object') {
    return [path, list[0]];
  }

  return undefined;
}

function collect(where: unknown, field: (path: string) => WhereDefaultField): Condition[] {
  if (!where || typeof where !== 'object' || Array.isArray(where)) return [];

  return Object.entries(where as Record<string, unknown>).flatMap(([key, value]): Condition[] => {
    const operator = key.toLowerCase();

    if (operator === 'and') {
      return Array.isArray(value) ? value.flatMap((item) => collect(item, field)) : [];
    }

    if (operator === 'or') {
      const branches = Array.isArray(value)
        ? value.map((item) => collect(item, field)).filter((found) => found.length > 0)
        : [];

      return branches.length === 1 ? (branches[0] ?? []) : [];
    }

    const condition = usable(key, value);

    return condition && field(key) ? [condition] : [];
  });
}

/**
 * The values a filter fixes for a new record, the way Airtable prefills from its filters: each
 * `equals`, or `in` with one value, through nested `and`. An `or` counts only when one of its
 * branches fixes values, as the filter builder's single `or: [{ and }]` does, and a field the person can't set is left out.
 */
export function whereDefaults(
  where: undefined | Where,
  field: (path: string) => WhereDefaultField,
): Record<string, unknown> {
  return collect(where, field).reduce<Record<string, unknown>>((data, [path, value]) => {
    const target = field(path);

    return mergePatch(data, setPath(path, target?.hasMany ? [value] : value));
  }, {});
}

/**
 * A new record's create data, later layers winning: the filters' values, then the group's value,
 * then the typed title. Field `defaultValue`s are left to the create, which applies them first.
 */
export function newRecordData({
  field,
  group,
  title,
  where,
}: {
  field: (path: string) => WhereDefaultField;
  /** The group's value as create data, as the list's group "+ Add" builds it. */
  group?: Record<string, unknown>;
  title?: { path: string; value: string };
  where?: Where;
}): Record<string, unknown> {
  const data = mergePatch(whereDefaults(where, field), group ?? {});

  return title ? mergePatch(data, setPath(title.path, title.value)) : data;
}
