import { FIELD_CELL_PATH } from './sanitizeOptionColors.js';

const BUILT_IN = new Map([
  ['createdAt', 'date'],
  ['updatedAt', 'date'],
  ['_status', 'select'],
]);

type CellField = { admin?: { components?: { Cell?: unknown } }; name?: string; type: string };

type BuiltCollection = { fields?: unknown; flattenedFields?: unknown };

/**
 * Gives the fields Payload adds during its own sanitize FrogBot's cell, as FrogBot's field sanitize
 * does for every other field: `createdAt` and `updatedAt` get the date cell ("5m ago"), and the
 * drafts `_status` a badge that fits its column. A field with its own `Cell` keeps it.
 */
export function withBuiltInCells(collection: BuiltCollection): void {
  const lists = [collection.fields, collection.flattenedFields].filter(
    (list): list is CellField[] => Array.isArray(list),
  );

  for (const fields of lists) {
    for (const field of fields) {
      if (!field.name || BUILT_IN.get(field.name) !== field.type) continue;
      if (field.admin?.components?.Cell) continue;

      field.admin = {
        ...field.admin,
        components: { ...field.admin?.components, Cell: FIELD_CELL_PATH },
      };
    }
  }
}
