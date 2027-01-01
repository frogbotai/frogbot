import { toPayloadRequest } from '../../seams/request.js';
import type { Where } from '../../types/payload.js';
import { pagedDelete } from '../bulkDelete.js';
import type { CollectionConfig } from './types.js';

export type CascadeDeleteProps = {
  collection: string;
  field: string;
  /** Limits the cascade to the documents that also match it. */
  where?: Where;
};

/** Appends a `beforeDelete` hook, after the collection's own, that deletes every `collection` document whose `field` points at the deleted document, in the same transaction. */
export function cascadeDelete(
  config: CollectionConfig,
  { collection, field, where }: CascadeDeleteProps,
): CollectionConfig {
  return {
    ...config,
    hooks: {
      ...config.hooks,
      beforeDelete: [
        ...(config.hooks?.beforeDelete ?? []),
        async ({ id, req }) => {
          const result = await pagedDelete(toPayloadRequest(req).payload)({
            collection,
            where: where
              ? { and: [{ [field]: { equals: id } }, where] }
              : { [field]: { equals: id } },
            req,
            overrideAccess: true,
            trash: true,
            depth: 0,
          });

          const [error] = result.errors;
          if (error) {
            throw new Error(
              `[frogbot] Could not delete ${collection} for ${config.slug} ${id}: ${error.message}`,
            );
          }
        },
      ],
    },
  };
}
