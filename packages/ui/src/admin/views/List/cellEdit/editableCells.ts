import { isId } from 'frogbot/internal';
import type { Field, PayloadRequest, SanitizedCollectionConfig, Where } from 'payload';
import { flattenTopLevelFields } from 'payload/shared';

import { getPath } from '../../cells.js';
import { type AnyField, readField, resolveFieldAtPath } from '../../fieldPath.js';

type Row = Record<string, unknown>;

type UpdateAccess = (args: {
  collection: SanitizedCollectionConfig;
  data: Row;
  doc: Row;
  id: number | string;
  req: PayloadRequest;
}) => boolean | Promise<boolean>;

function fieldUpdateAccess(fields: readonly AnyField[], path: string): UpdateAccess[] {
  const found = resolveFieldAtPath(fields, path);

  return found
    ? [...found.parents, readField(found.field)].flatMap(({ access }) =>
        typeof access?.update === 'function' ? [access.update as UpdateAccess] : [],
      )
    : [];
}

/**
 * The columns each row can edit, when that depends on the record: a collection `access.update`
 * that returns a query, or a field `access.update` (on the field or a group above it), runs per
 * record, the way the edit page checks it. `undefined` when every row edits every column.
 */
export async function findEditableCells({
  collectionConfig,
  columns,
  docs,
  req,
}: {
  collectionConfig: SanitizedCollectionConfig;
  columns: string[];
  docs: Row[];
  req: PayloadRequest;
}): Promise<Record<string, string[]> | undefined> {
  const ids = docs.map(({ id }) => id).filter(isId);

  if (!columns.length || !ids.length) return undefined;

  const checks = columns.map((path) => ({
    access: fieldUpdateAccess(collectionConfig.fields, path),
    path,
  }));

  const byField = checks.some(({ access }) => access.length > 0);
  const byRow: boolean | Where = await collectionConfig.access.update({
    req,
    slug: collectionConfig.slug,
  });

  if (byRow === true && !byField) return undefined;

  const cells: Record<string, string[]> = Object.fromEntries(ids.map((id) => [String(id), []]));

  if (!byRow) return cells;

  const inPage: Where = { id: { in: ids } };
  const { docs: records } = await req.payload.find({
    collection: collectionConfig.slug,
    depth: 0,
    draft: Boolean(collectionConfig.versions?.drafts),
    limit: ids.length,
    overrideAccess: true,
    pagination: false,
    req,
    where: byRow === true ? inPage : { and: [inPage, byRow] },
  });

  await Promise.all(
    (records as Row[]).map(async (record) => {
      if (!isId(record.id)) return;
      const { id } = record;

      const allowed = await Promise.all(
        checks.map(async ({ access, path }) => {
          for (const update of access) {
            if (
              !(await update({ collection: collectionConfig, data: record, doc: record, id, req }))
            ) {
              return undefined;
            }
          }

          return path;
        }),
      );

      cells[String(id)] = allowed.filter((path) => path !== undefined);
    }),
  );

  return cells;
}

function cellValue(value: unknown): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'id' in value) {
    return value.id;
  }

  return value ?? null;
}

/**
 * Each row's own values for the editable columns, by row id and path, so a cell editor opens on
 * the value the row shows without fetching the record. A populated relationship is its id, and a
 * date with a time zone brings its `_tz` value.
 */
export function readCellValues({
  columns,
  docs,
}: {
  columns: string[];
  docs: Row[];
}): Record<string, Record<string, unknown>> | undefined {
  if (!columns.length || !docs.length) return undefined;

  return Object.fromEntries(
    docs.flatMap((doc) => {
      if (!isId(doc.id)) return [];

      const values: Record<string, unknown> = {};

      for (const path of columns) {
        values[path] = cellValue(getPath(doc, path));

        const zone = getPath(doc, `${path}_tz`);

        if (typeof zone === 'string') values[`${path}_tz`] = zone;
      }

      return [[String(doc.id), values]];
    }),
  );
}

/**
 * Whether a cell's field and every field above it render without an `admin.condition`. A
 * condition reads sibling values the row doesn't hold, so such a cell keeps loading its record.
 */
export function isUnconditional(fields: Field[], path: string): boolean {
  let level: Field[] = fields;

  for (const part of path.split('.')) {
    const field = (flattenTopLevelFields(level) as Field[]).find(
      (item) => 'name' in item && item.name === part,
    );

    if (!field || field.admin?.condition) return false;

    level = 'fields' in field ? field.fields : [];
  }

  return true;
}
