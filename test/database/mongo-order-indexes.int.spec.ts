import { type Args, isMongooseAdapter, mongooseAdapter } from '@frogbotai/db-mongodb';
import { BasePayload, buildConfig, type CollectionConfig, type Payload } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { testDatabaseName } from '../__helpers/shared/testPorts.js';

const url = `mongodb://localhost:27018/${testDatabaseName('frogbot-test-order')}?directConnection=true&replicaSet=rs0`;

describe.skipIf(process.env.FROGBOT_DATABASE !== 'mongodb')('MongoDB manual order', () => {
  const started: Payload[] = [];

  const start = async (args: Partial<Args> = {}, collection: Partial<CollectionConfig> = {}) => {
    const payload = new BasePayload();

    await payload.init({
      config: await buildConfig({
        secret: 'mongo-order-secret',
        db: mongooseAdapter({ url, ...args }),
        collections: [
          {
            slug: 'tasks',
            orderable: true,
            fields: [{ name: 'title', type: 'text' }],
            ...collection,
          },
        ],
        typescript: { autoGenerate: false },
      }),
    });

    started.push(payload);

    if (!isMongooseAdapter(payload.db)) throw new Error('expected the MongoDB adapter');

    const { connection } = payload.db;

    return { payload, database: connection.db!, records: connection.collection('tasks') };
  };

  const seed = ({ records }: Awaited<ReturnType<typeof start>>) =>
    records.insertMany(
      Array.from({ length: 300 }, (_, index) => ({
        _order: `c${String(index).padStart(3, '0')}V`,
        createdAt: new Date(index),
        title: String(index),
      })),
    );

  const recordsRead = async (
    { database }: Awaited<ReturnType<typeof start>>,
    work: () => Promise<unknown>,
  ) => {
    await database.command({ profile: 2 });
    await work();
    await database.command({ profile: 0 });

    const queries = await database
      .collection('system.profile')
      .find({ ns: `${database.databaseName}.tasks`, 'command.sort': { $exists: true } })
      .toArray();

    await database.collection('system.profile').drop();

    return queries.reduce((total, { docsExamined }) => total + docsExamined, 0);
  };

  beforeEach(() => {
    vi.stubEnv('PAYLOAD_DROP_DATABASE', 'false');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();

    const [first] = started;
    if (first && isMongooseAdapter(first.db)) await first.db.connection.dropDatabase();

    await Promise.all(started.splice(0).map((payload) => payload.destroy()));
  });

  it('reads one page for a list with a trash and one record for a new one', async () => {
    const app = await start({}, { trash: true });

    await seed(app);

    expect(
      await recordsRead(app, () =>
        app.payload.find({ collection: 'tasks', limit: 10, overrideAccess: true }),
      ),
    ).toBe(10);

    expect(
      await recordsRead(app, () =>
        app.payload.create({ collection: 'tasks', data: {}, overrideAccess: true }),
      ),
    ).toBe(1);
  });

  it.each([{}, { timestamps: false, versions: false as const }])(
    'keeps a filtered list without a trash on its old plan and reads one record for a new one (%o)',
    async (collection) => {
      const app = await start({}, collection);

      await seed(app);

      const plan = await app.records
        .find({ title: { $in: ['299'] } })
        .sort({ _order: 1, [collection.timestamps === false ? '_id' : 'createdAt']: -1 })
        .limit(10)
        .explain('queryPlanner');

      expect(JSON.stringify(plan.queryPlanner.winningPlan)).toContain('COLLSCAN');

      expect(
        await recordsRead(app, () =>
          app.payload.create({ collection: 'tasks', data: {}, overrideAccess: true }),
        ),
      ).toBe(1);
    },
  );

  it('starts when the same index exists under another name', async () => {
    const { records } = await start({ connectOptions: { autoIndex: false } }, { trash: true });

    await records.createIndex({ _order: 1, createdAt: -1 }, { name: 'by_hand' });

    await start({}, { trash: true });

    const names = (await records.indexes()).map(({ name }) => name);

    expect(names).toContain('by_hand');
    expect(names).not.toContain('_order_1_createdAt_-1');
    expect(names).toContain('_order_1_createdAt_1');
  });

  it('adds nothing when autoIndex is off', async () => {
    const { records } = await start({ connectOptions: { autoIndex: false } });

    await records.insertOne({});

    expect((await records.indexes()).map(({ name }) => name)).toEqual(['_id_']);
  });
});
