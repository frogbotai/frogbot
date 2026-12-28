import type { MongooseAdapter } from '@payloadcms/db-mongodb';
import type { FlattenedField } from 'payload';
import { hasDraftsEnabled } from 'payload';

/**
 * Indexes single relationships and uploads, as the SQL adapters do, so a list filtered by one doesn't
 * read the whole collection. A field with `index: true` that points at several collections gets one on
 * its `value`, which its own index on the whole `{ relationTo, value }` can't serve. Fields in arrays
 * and blocks are left out: they would add an index entry per row to every save. An index the app
 * declares comes first, and one MongoDB refuses is logged and never stops startup.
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
      targets.flatMap(({ Model, paths }) => {
        const autoIndex = Model?.schema.get('autoIndex') ?? database.connection.get('autoIndex');

        if (!Model || (!autoIndex && !database.ensureIndexes)) return [];

        const declared = Model.schema.indexes();

        return paths
          .filter((path) => !declared.some((index) => serves(index, path)))
          .map((path) =>
            Model.collection.createIndex({ [path]: 1 }).catch((err: unknown) =>
              logger.warn({
                err,
                msg: `Could not index "${path}" in "${Model.collection.name}". Lists filtered by it may be slower.`,
              }),
            ),
          );
      }),
    );
  };
}

function serves(
  [keys, options]: [Record<string, unknown>, { partialFilterExpression?: unknown }?],
  path: string,
): boolean {
  const [first, ...rest] = Object.keys(keys);

  return first === path && (!rest.length || !options?.partialFilterExpression);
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
