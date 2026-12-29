import type { SanitizedCollectionConfig } from 'payload';

import { fromPayloadCollectionConfig } from '../seams/config.js';
import type { Collection } from './config/types.js';

export function toCollection(
  collection: SanitizedCollectionConfig,
  search: Collection['search'],
): Collection {
  return {
    slug: collection.slug,
    config: fromPayloadCollectionConfig(collection),
    useAsTitle: collection.admin.useAsTitle ?? 'id',
    ...(search ? { search } : {}),
  };
}
