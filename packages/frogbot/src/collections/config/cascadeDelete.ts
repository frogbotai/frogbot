import { toPayloadRequest } from '../../seams/request.js';
import type { Where } from '../../types/payload.js';
import { pagedDelete } from '../bulkDelete.js';
import type { CollectionConfig } from './types.js';

export type CascadeDeleteProps = {
  collection: string;
  field: string;
  /** Set when `field` is text that holds the id, not a relationship. SQLite never matches a number to text. */
  text?: boolean;
  /** Limits the cascade to the documents that also match it. */
  where?: Where;
};

/** Appends a `beforeDelete` hook, after the collection's own, that deletes every `collection` document whose `field` points at the deleted document, in the same transaction. */
export function cascadeDelete(
  config: CollectionConfig,
  { collection, field, text = false, where }: CascadeDeleteProps,
): CollectionConfig {
  return {
    ...config,
    hooks: {
      ...config.hooks,
      beforeDelete: [
        ...(config.hooks?.beforeDelete ?? []),
        async ({ id, req }) => {
          const owned: Where = { [field]: { equals: text ? String(id) : id } };
          const result = await pagedDelete(toPayloadRequest(req).payload)({
            collection,
            where: where ? { and: [owned, where] } : owned,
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
