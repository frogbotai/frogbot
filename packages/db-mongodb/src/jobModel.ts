import type { MongooseAdapter } from '@payloadcms/db-mongodb';
import { transform } from '@payloadcms/db-mongodb/internal';
import type { Field } from 'payload';

export function getJobModel(adapter: MongooseAdapter): {
  fields: Field[];
  Model: MongooseAdapter['collections'][string];
} {
  const collection = adapter.payload.collections['payload-jobs'];
  const Model = adapter.collections['payload-jobs'];

  if (!collection || !Model) throw new Error('FrogBot jobs collection is not initialized.');

  return { fields: collection.config.fields, Model };
}

export function transformJobUpdate({
  adapter,
  data,
}: {
  adapter: MongooseAdapter;
  data: Record<string, unknown>;
}) {
  const { fields } = getJobModel(adapter);
  const $inc: Record<string, number> = {};
  const $push: Record<string, unknown> = {};
  const $addToSet: Record<string, unknown> = {};
  const $pull: Record<string, unknown> = {};

  transform({ adapter, data, fields, operation: 'write', $inc, $push, $addToSet, $pull });

  const update: Record<string, Record<string, unknown>> = { $set: data };

  for (const [operator, values] of Object.entries({ $inc, $push, $addToSet, $pull })) {
    if (Object.keys(values).length) update[operator] = values;
  }

  return update;
}
