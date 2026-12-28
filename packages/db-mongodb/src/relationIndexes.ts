import type { MongooseAdapter } from '@payloadcms/db-mongodb';
import type { FlattenedField } from 'payload';
import { hasDraftsEnabled } from 'payload';

const MAX_INDEXES = 32;

/**
 * Indexes single relationships and uploads, as the SQL adapters do, so a list filtered by one doesn't
 * read the whole collection. A field with `index: true` that points at several collections gets one on
 * its `value`, which its own index on the whole `{ relationTo, value }` can't serve. Fields in arrays
 * and blocks are left out: they would add an index entry per row to every save.
 *
 * They end in `_id`, so an index the app declares for the same field later has other keys and another
 * name. They only add speed, so a failure is logged and never stops startup.
 */
export function installRelationIndexes(database: MongooseAdapter) {
  const connect = database.connect!;

  database.connect = async (options) => {
    await connect.call(database, options);

    if (database.url === false) return;

    const { config, logger } = database.payload;

    const targets = config.collections.flatMap((collection) => {
      const paths = relationPaths(collection.flattenedFields);
      const Drafts = hasDraftsEnabled(collection) && database.versions[collection.slug];

      return [
        { Model: database.collections[collection.slug], paths },
        ...(Drafts ? [{ Model: Drafts, paths: paths.map((path) => `version.${path}`) }] : []),
      ];
    });

    await Promise.all(
      targets.map(async ({ Model, paths }) => {
        const autoIndex = Model?.schema.get('autoIndex') ?? database.connection.get('autoIndex');

        if (!Model || (!autoIndex && !database.ensureIndexes)) return;

        await addIndexes(Model.collection, paths).catch((err: unknown) =>
          logger.warn({
            err,
            msg: `Could not index every relationship in "${Model.collection.name}". Lists filtered by one may be slower.`,
          }),
        );
      }),
    );
  };
}

async function addIndexes(
  collection: MongooseAdapter['collections'][string]['collection'],
  paths: string[],
): Promise<void> {
  if (!paths.length) return;

  const existing = await collection.indexes();
  const missing = paths
    .filter((path) => !existing.some((index) => serves(index, path)))
    .slice(0, Math.max(0, MAX_INDEXES - existing.length));

  await Promise.all(missing.map((path) => collection.createIndex({ [path]: 1, _id: 1 })));
}

function serves(
  {
    hidden,
    key,
    partialFilterExpression,
  }: { hidden?: unknown; key: object; partialFilterExpression?: unknown },
  path: string,
): boolean {
  return Object.keys(key)[0] === path && !partialFilterExpression && !hidden;
}

function relationPaths(fields: FlattenedField[], parent = ''): string[] {
  return fields.flatMap((field) => {
    if (('virtual' in field && field.virtual) || ('localized' in field && field.localized)) {
      return [];
    }

    const path = `${parent}${field.name}`;

    if (field.type === 'group' || field.type === 'tab') {
      return relationPaths(field.flattenedFields, `${path}.`);
    }

    if (field.type !== 'relationship' && field.type !== 'upload') return [];
    if (Array.isArray(field.relationTo)) return field.index ? [`${path}.value`] : [];

    return field.hasMany ? [] : [path];
  });
}
