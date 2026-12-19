import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig as PayloadCollectionConfig,
  PayloadRequest,
} from 'payload';

import { unwrapSessionPayload } from '../auth/operation.js';
import { isInternalCollection } from '../collections/config/internal.js';
import { collectChange } from './collector.js';
import { getChangesRuntime } from './runtime.js';
import type { RecordChange } from './types.js';

async function record({ change, req }: { change: RecordChange; req: PayloadRequest }) {
  getChangesRuntime(unwrapSessionPayload(req.payload))?.record({
    change,
    transactionID: await req.transactionID,
  });
}

const publishChange: CollectionAfterChangeHook = async ({
  collection,
  doc,
  operation,
  previousDoc,
  req,
}) => {
  const updatedAt: unknown = doc.updatedAt;

  collectChange(req.context, { collection: collection.slug, id: doc.id, previousDoc, doc });

  await record({
    change: {
      collection: collection.slug,
      id: doc.id,
      operation,
      updatedAt: typeof updatedAt === 'string' ? updatedAt : new Date().toISOString(),
    },
    req,
  });

  return doc;
};

const publishDelete: CollectionAfterDeleteHook = async ({ collection, id, req }) => {
  await record({
    change: {
      collection: collection.slug,
      id,
      operation: 'delete',
      updatedAt: new Date().toISOString(),
    },
    req,
  });
};

/** App collections publish their changes; FrogBot's and Payload's own collections don't. */
export function publishesChanges(collection: Pick<PayloadCollectionConfig, 'custom' | 'slug'>) {
  return !isInternalCollection(collection) && !collection.slug.startsWith('payload-');
}

export function withChangeHooks(collection: PayloadCollectionConfig): PayloadCollectionConfig {
  if (!publishesChanges(collection)) return collection;

  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      afterChange: [...(collection.hooks?.afterChange ?? []), publishChange],
      afterDelete: [...(collection.hooks?.afterDelete ?? []), publishDelete],
    },
  };
}
