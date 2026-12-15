import { docAccessOperation, type PayloadRequest } from 'payload';

/**
 * Whether the user may move the collection's records to the trash: its delete access checked with a
 * `deletedAt`, the way Payload's list view checks it. A denied or failed check reads as `false`.
 */
export async function canTrash({
  collectionSlug,
  req,
}: {
  collectionSlug: string;
  req: PayloadRequest;
}): Promise<boolean> {
  const collection = req.payload.collections[collectionSlug];
  if (!collection?.config.trash) return false;

  return docAccessOperation({
    collection,
    data: { deletedAt: new Date().toISOString() },
    req,
  }).then(
    (permissions) => Boolean(permissions.delete),
    () => false,
  );
}
