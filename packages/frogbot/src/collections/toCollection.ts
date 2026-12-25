import type { SanitizedCollectionConfig } from 'payload';

import { fromPayloadCollectionConfig } from '../seams/config.js';
import type { Collection } from './config/types.js';

export function toCollection(
  collection: SanitizedCollectionConfig,
  search: Collection['search'],
): Collection {
  const custom = (collection.custom as { frogbot?: { auth?: boolean } } | undefined)?.frogbot;

  return {
    slug: collection.slug,
    config: fromPayloadCollectionConfig(collection),
    auth: custom?.auth ?? false,
    useAsTitle: collection.admin.useAsTitle ?? 'id',
    ...(search ? { search } : {}),
  };
}
