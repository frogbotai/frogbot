import type { MongooseAdapter } from '@payloadcms/db-mongodb';

/**
 * Indexes the manual order of collections with a board together with the field that breaks its ties:
 * newest first for lists, oldest first for the search from the end that places a new record last.
 * They only add speed, so a failure, such as an index with the same keys under another name, is
 * logged and never stops startup.
 */
export function installOrderIndexes(database: MongooseAdapter) {
  const connect = database.connect!;

  database.connect = async (options) => {
    await connect.call(database, options);

    if (database.url === false || database.disableFallbackSort || database.collation) return;

    const { config, logger } = database.payload;

    await Promise.all(
      config.collections.flatMap(({ orderable, slug, timestamps }) => {
        const Model = database.collections[slug];

        if (!orderable || !Model) return [];

        const autoIndex = Model.schema.get('autoIndex') ?? database.connection.get('autoIndex');

        if (!autoIndex && !database.ensureIndexes) return [];

        const tieBreaker = timestamps === false ? '_id' : 'createdAt';

        return ([-1, 1] as const).map((direction) =>
          Model.collection
            .createIndex({ _order: 1, [tieBreaker]: direction })
            .catch((err: unknown) =>
              logger.warn({
                err,
                msg: `Could not create a manual order index for "${slug}". Lists in manual order may be slower.`,
              }),
            ),
        );
      }),
    );
  };
}
