import type { MongooseAdapter } from '@payloadcms/db-mongodb';
import type { FlattenedField } from 'payload';
import { hasDraftsEnabled } from 'payload';

const PREFIX = 'frogbot_relation_';

const MAX_INDEXES = 56;

/**
 * Indexes single relationships and uploads, as the SQL adapters do, so a list filtered by one doesn't
 * read the whole collection. A field with `index: true` that points at several collections gets one on
 * its `value`, which its own index on the whole `{ relationTo, value }` can't serve. Fields in arrays
 * and blocks are left out: they would add an index entry per row to every save.
 *
 * The app's own indexes come first. These end in `_id`, so one the app declares later has other keys
 * and another name, and they are dropped once another index serves the field or room runs short.
 * They only add speed, so a failure is logged and never stops startup.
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

        await syncIndexes(Model.collection, paths).catch((err: unknown) =>
          logger.warn({
            err,
            msg: `Could not index every relationship in "${Model.collection.name}". Lists filtered by one may be slower.`,
          }),
        );
      }),
    );
  };
}

async function syncIndexes(
  collection: MongooseAdapter['collections'][string]['collection'],
  paths: string[],
): Promise<void> {
  if (!paths.length) return;

  const existing = await collection.indexes();
  const made = existing.flatMap(({ name }) => (name?.startsWith(PREFIX) ? [name] : []));
  const others = existing.filter(({ name }) => !name?.startsWith(PREFIX));

  const wanted = paths
    .filter((path) => !others.some((index) => serves(index, path)))
    .slice(0, Math.max(0, MAX_INDEXES - others.length));

  const names = new Set(wanted.map((path) => PREFIX + path));

  await Promise.all([
    ...made.filter((name) => !names.has(name)).map((name) => collection.dropIndex(name)),
    ...wanted
      .filter((path) => !made.includes(PREFIX + path))
      .map((path) => collection.createIndex({ [path]: 1, _id: 1 }, { name: PREFIX + path })),
  ]);
}

function serves(
  { key, partialFilterExpression }: { key: object; partialFilterExpression?: unknown },
  path: string,
): boolean {
  return Object.keys(key)[0] === path && !partialFilterExpression;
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
