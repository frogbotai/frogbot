import { BasePayload, buildConfig, type CollectionConfig, type Payload } from 'payload';
import { describe, expect, it } from 'vitest';

import { postgresAdapter } from '../../../../packages/db-postgres/src/index.js';
import { sqliteAdapter } from '../../../../packages/db-sqlite/src/index.js';

const collection = (slug: string, options: Partial<CollectionConfig> = {}): CollectionConfig => ({
  slug,
  trash: true,
  orderable: true,
  fields: [{ name: 'title', type: 'text' }],
  ...options,
});

type RawIndex = { name: string; on: string | string[]; unique?: boolean };

const sqlite = () => sqliteAdapter({ client: { url: ':memory:' } });

describe('the trash order index', () => {
  async function trashOrderIndexes(
    collections: CollectionConfig[],
    create: () => ReturnType<typeof sqlite> | ReturnType<typeof postgresAdapter> = sqlite,
  ) {
    const db = create();
    const payload = new BasePayload();

    payload.config = await buildConfig({ secret: 'trash-order-test', db, collections });

    payload.collections = Object.fromEntries(
      payload.config.collections.map((config) => [config.slug, { config }]),
    );

    const adapter: object = db.init({ payload });

    payload.db = adapter as Payload['db'];
    await payload.db.init!();

    const { rawTables } = adapter as {
      rawTables: Record<string, { indexes?: Record<string, RawIndex> }>;
    };

    return Object.fromEntries(
      Object.entries(rawTables).flatMap(([table, { indexes = {} }]) =>
        Object.values(indexes)
          .filter(({ on }) => String(on) === 'deletedAt,_order')
          .map(({ name }) => [table, name]),
      ),
    );
  }

  it('covers a collection with both a manual order and a trash, and no other', async () => {
    expect(
      await trashOrderIndexes([
        collection('tasks', { versions: { drafts: true } }),
        collection('noTrash', { trash: false }),
        collection('noOrder', { orderable: false }),
      ]),
    ).toEqual({ tasks: 'tasks_deleted_at_order_idx' });
  });

  it('keeps its name when another collection is listed first', async () => {
    expect(await trashOrderIndexes([collection('alpha'), collection('tasks')])).toEqual({
      alpha: 'alpha_deleted_at_order_idx',
      tasks: 'tasks_deleted_at_order_idx',
    });
  });

  it('fits the database limit on a long collection name', async () => {
    const slug = 'a'.repeat(50);
    const name = (await trashOrderIndexes([collection(slug)]))[slug];

    expect(name.length).toBeLessThanOrEqual(63);
  });

  it('is left out on Postgres, which reads the manual order without a sort already', async () => {
    expect(
      await trashOrderIndexes([collection('tasks')], () => postgresAdapter({ pool: {} })),
    ).toEqual({});
  });
});
