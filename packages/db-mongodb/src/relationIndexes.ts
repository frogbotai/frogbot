import type { MongooseAdapter } from '@payloadcms/db-mongodb';
import type { FlattenedField } from 'payload';
import { hasDraftsEnabled } from 'payload';

/**
 * Indexes single relationships and uploads, as the SQL adapters do, so a list filtered by one doesn't
 * read the whole collection. A field with `index: true` that points at several collections gets one on
 * its `value`, which its own index on the whole `{ relationTo, value }` can't serve. Fields that hold
 * many records or sit in arrays and blocks are left out: they would add an index entry per value to
 * every save.
 *
 * They end in `_id`, so an index the app declares for the same field later has other keys and another
 * name. They only add speed, so those MongoDB refuses are logged and never stop startup.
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

        const failed = await addIndexes(Model.collection, paths);

        if (!failed.length) return;

        logger.warn({
          err: failed[0].err,
          msg: `Could not index ${failed.map(({ path }) => `"${path}"`).join(', ')} in "${Model.collection.name}". Lists filtered by them may be slower.`,
        });
      }),
    );
  };
}

async function addIndexes(
  collection: MongooseAdapter['collections'][string]['collection'],
  paths: string[],
): Promise<{ err: unknown; path: string }[]> {
  if (!paths.length) return [];

  const existing = await collection.indexes().catch(() => []);
  const missing = paths.filter((path) => !existing.some((index) => serves(index, path)));

  const results = await Promise.all(
    missing.map((path) =>
      collection.createIndex({ [path]: 1, _id: 1 }).then(
        () => [],
        (err: unknown) => [{ err, path }],
      ),
    ),
  );

  return results.flat();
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

    if ((field.type !== 'relationship' && field.type !== 'upload') || field.hasMany) return [];
    if (Array.isArray(field.relationTo)) return field.index ? [`${path}.value`] : [];

    return [path];
  });
}
