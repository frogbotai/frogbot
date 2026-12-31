import type { CollectionConfig } from '../collections/config/types.js';
import type { Where } from '../types/payload.js';

export type CascadeTrashProps = {
  field: string;
  /** Limits the cascade to the documents that also match it. */
  where?: Where;
};

/**
 * Appends an `afterChange` hook that trashes the documents of the same collection whose `field` points at a document
 * when it is trashed, and restores the ones trashed with it when it is restored, in the same transaction.
 */
export function cascadeTrash(
  config: CollectionConfig,
  { field, where }: CascadeTrashProps,
): CollectionConfig {
  return {
    ...config,
    hooks: {
      ...config.hooks,
      afterChange: [
        ...(config.hooks?.afterChange ?? []),
        async ({ doc, previousDoc, operation, req }) => {
          if (operation !== 'update') return doc;

          const deletedAt = (doc as { deletedAt?: string | null }).deletedAt ?? null;
          const previous =
            (previousDoc as { deletedAt?: string | null } | undefined)?.deletedAt ?? null;

          if (Boolean(deletedAt) === Boolean(previous)) return doc;

          const result = await req.frogbot.update({
            collection: config.slug,
            where: {
              and: [
                { [field]: { equals: doc.id } },
                ...(where ? [where] : []),
                deletedAt ? { deletedAt: { exists: false } } : { deletedAt: { equals: previous } },
              ],
            },
            data: { deletedAt },
            trash: true,
            depth: 0,
            req,
            overrideAccess: true,
          });

          const [error] = result.errors;

          if (error) {
            throw new Error(
              `[frogbot] Could not ${deletedAt ? 'trash' : 'restore'} ${config.slug} ${String(error.id)} with ${String(doc.id)}: ${error.message}`,
            );
          }

          return doc;
        },
      ],
    },
  };
}
