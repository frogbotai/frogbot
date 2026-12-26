import type { FrogBotRequest } from '../types/request.js';
import type { DocID } from './config/types.js';

/** The arguments of `toStoredID`. */
export type ToStoredIDArgs = { collection: string; id: DocID; req: FrogBotRequest };

const MAX_SERIAL_ID = 2 ** 31 - 1;

const OBJECT_ID = /^[\da-f]{24}$/i;

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/**
 * An id kept as text, as `collection` stores it, or `null` when no document there can have it.
 * Leave a `null` out of a query: Postgres and MongoDB can fail the whole query on such an id.
 *
 * @example
 * toStoredID({ collection: 'posts', id: '12', req }); // 12 when post ids are numbers
 */
export function toStoredID({ collection, id, req }: ToStoredIDArgs): DocID | null {
  const { collections, db } = req.frogbot;
  const field = collections[collection]?.config.flattenedFields.find(({ name }) => name === 'id');
  const text = String(id);

  if ((field?.type ?? db.defaultIDType) === 'number') {
    const number = Number(text);

    if (!Number.isFinite(number) || String(number) !== text) return null;
    if (field) return number;

    const max = db.name === 'postgres' ? MAX_SERIAL_ID : Number.MAX_SAFE_INTEGER;

    return Number.isInteger(number) && Math.abs(number) <= max ? number : null;
  }

  if (!field && db.name === 'mongoose' && !OBJECT_ID.test(text)) return null;
  if (!field && db.name === 'postgres' && !UUID.test(text)) return null;

  return text;
}
