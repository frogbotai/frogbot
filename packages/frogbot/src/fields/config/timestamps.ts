import { FIELD_CELL_PATH } from './sanitizeOptionColors.js';

const STAMPS = new Set(['createdAt', 'updatedAt']);

type CellField = { admin?: { components?: { Cell?: unknown } }; name?: string; type: string };

type StampedCollection = { fields?: unknown; flattenedFields?: unknown };

/**
 * Gives the `createdAt` and `updatedAt` fields Payload adds during its own sanitize FrogBot's date
 * cell ("5m ago"), as FrogBot's field sanitize does for every other date field. A field with its
 * own `Cell` keeps it.
 */
export function withTimestampCells(collection: StampedCollection): void {
  const lists = [collection.fields, collection.flattenedFields].filter(
    (list): list is CellField[] => Array.isArray(list),
  );

  for (const fields of lists) {
    for (const field of fields) {
      if (field.type !== 'date' || !field.name || !STAMPS.has(field.name)) continue;
      if (field.admin?.components?.Cell) continue;

      field.admin = {
        ...field.admin,
        components: { ...field.admin?.components, Cell: FIELD_CELL_PATH },
      };
    }
  }
}
