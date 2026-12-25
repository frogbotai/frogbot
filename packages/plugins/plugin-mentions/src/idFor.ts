import type { FrogBotRequest } from 'frogbot';

/** An id as `collection` stores it: a number when its `id` field, or the database's default, is one. */
export function idFor(
  req: FrogBotRequest,
  collection: string,
  id: number | string,
): number | string {
  const { collections, db } = req.frogbot;
  const field = collections[collection]?.config.flattenedFields.find(({ name }) => name === 'id');

  return (field?.type ?? db.defaultIDType) === 'number' ? Number(id) : String(id);
}
