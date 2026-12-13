import type { PayloadRequest } from 'payload';

import { type MentionCollection, mentionsOf, newChipId, personName } from '../shared.js';
import { lookup } from './lookup.js';

function nodeAt(value: unknown, path: (number | string)[]): Record<string, unknown> | undefined {
  let node: unknown = value;

  for (const key of path) {
    if (!node || typeof node !== 'object') return undefined;

    node = (node as Record<string | number, unknown>)[key];
  }

  return node && typeof node === 'object' ? (node as Record<string, unknown>) : undefined;
}

/**
 * Before a save: gives every chip without an id a new one, so content written through the API
 * gets ids too, and puts back the stored name of a chip saved by someone who saw "No access".
 */
export async function fillChips(args: {
  collections: Map<string, MentionCollection>;
  req: PayloadRequest;
  value: unknown;
}): Promise<void> {
  const { collections, req, value } = args;

  await Promise.all(
    mentionsOf(value).map(async (mention) => {
      const node = nodeAt(value, mention.path);

      if (!node) return;
      if (!mention.chipId) node.chipId = newChipId();

      const collection = mention.relationTo ? collections.get(mention.relationTo) : undefined;

      if (mention.kind === 'agent' || mention.label || !collection || mention.value === '') return;

      const doc = await lookup({
        collection: collection.slug,
        id: mention.value,
        overrideAccess: true,
        req,
      });

      if (doc) node.label = personName(doc, collection.titleField);
    }),
  );
}
