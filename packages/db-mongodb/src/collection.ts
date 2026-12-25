import type { MongooseAdapter } from '@payloadcms/db-mongodb';
import type { FlattenedField } from 'payload';
import { buildVersionCollectionFields } from 'payload';

export type CollectionModel = MongooseAdapter['collections'][string];

/** The Mongoose model a collection's documents live in, or its versions'. */
export function getModel({
  adapter,
  collection,
  versions,
}: {
  adapter: MongooseAdapter;
  collection: string;
  versions: boolean;
}): CollectionModel {
  return versions ? adapter.versions[collection] : adapter.collections[collection];
}

/** The fields `getModel`'s documents have. */
export function getFields({
  adapter,
  collection,
  versions,
}: {
  adapter: MongooseAdapter;
  collection: string;
  versions: boolean;
}): FlattenedField[] {
  const { config } = adapter.payload.collections[collection];

  return versions
    ? buildVersionCollectionFields(adapter.payload.config, config, true)
    : config.flattenedFields;
}
