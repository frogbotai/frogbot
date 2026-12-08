import { FIELD_CELL_PATH } from './sanitizeOptionColors.js';

const STAMPS = new Set(['createdAt', 'updatedAt']);

type CellField = { admin?: { components?: { Cell?: unknown } }; name?: string; type: string };

type StampedCollection = { fields: CellField[]; flattenedFields: CellField[] };

/**
 * Gives the `createdAt` and `updatedAt` fields Payload adds during its own sanitize FrogBot's date
 * cell ("5m ago"), as FrogBot's field sanitize does for every other date field. A field with its
 * own `Cell` keeps it.
 */
export function withTimestampCells(collection: StampedCollection): void {
  for (const fields of [collection.fields, collection.flattenedFields]) {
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
