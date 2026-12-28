import { type Args, isMongooseAdapter, mongooseAdapter } from '@frogbotai/db-mongodb';
import { BasePayload, buildConfig, type CollectionConfig, type Payload, type Where } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { testDatabaseName } from '../__helpers/shared/testPorts.js';

const url = `mongodb://localhost:27018/${testDatabaseName('frogbot-test-relation')}?directConnection=true&replicaSet=rs0`;

const PROJECTS = Array.from({ length: 30 }, (_, index) => `${index}`.padStart(24, '0'));

describe.skipIf(process.env.FROGBOT_DATABASE !== 'mongodb')('MongoDB relationship indexes', () => {
  const started: Payload[] = [];

  const start = async (args: Partial<Args> = {}, collection: Partial<CollectionConfig> = {}) => {
    const payload = new BasePayload();

    await payload.init({
      config: await buildConfig({
        secret: 'mongo-relation-secret',
        db: mongooseAdapter({ url, ...args }),
        collections: [
          { slug: 'projects', fields: [] },
          {
            slug: 'tasks',
            fields: [
              { name: 'project', type: 'relationship', relationTo: 'projects' },
              {
                name: 'about',
                type: 'relationship',
                index: true,
                relationTo: ['projects', 'tasks'],
              },
            ],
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

  const seed = ({ payload }: Awaited<ReturnType<typeof start>>) =>
    Promise.all(
      Array.from({ length: 300 }, (_, index) => {
        const project = PROJECTS[index % PROJECTS.length];

        return payload.db.create({
          collection: 'tasks',
          data: { project, about: { relationTo: 'projects', value: project } },
        });
      }),
    );

  const read = async (
    { database, payload }: Awaited<ReturnType<typeof start>>,
    where: Where,
    draft = false,
  ) => {
    await database.command({ profile: 2 });

    const { docs, totalDocs } = await payload.find({
      collection: 'tasks',
      depth: 0,
      draft,
      limit: 5,
      overrideAccess: true,
      where,
    });

    await database.command({ profile: 0 });

    const queries = await database
      .collection('system.profile')
      .find({ ns: { $ne: `${database.databaseName}.system.profile` }, docsExamined: { $gt: 0 } })
      .toArray();

    await database.collection('system.profile').drop();

    return {
      found: docs.length,
      most: Math.max(...queries.map(({ docsExamined }) => docsExamined)),
      totalDocs,
    };
  };

  const indexNames = async ({ records }: Awaited<ReturnType<typeof start>>) =>
    (await records.indexes()).map(({ name }) => name);

  beforeEach(() => {
    vi.stubEnv('PAYLOAD_DROP_DATABASE', 'false');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();

    const [first] = started;
    if (first && isMongooseAdapter(first.db)) await first.db.connection.dropDatabase();

    await Promise.all(started.splice(0).map((payload) => payload.destroy()));
  });

  it.each<[string, Where]>([
    ['one collection', { project: { equals: PROJECTS[3] } }],
    ['several collections', { 'about.value': { equals: PROJECTS[3] } }],
  ])('read only the matching records for a field that points at %s', async (_, where) => {
    const app = await start({}, { trash: true });

    await seed(app);

    expect(await read(app, where)).toEqual({ found: 5, most: 10, totalDocs: 10 });
  });

  it('read only the matching versions for a list of drafts', async () => {
    const app = await start({}, { versions: { drafts: true } });

    await Promise.all(
      Array.from({ length: 60 }, (_, index) =>
        app.payload.create({
          collection: 'tasks',
          data: { project: PROJECTS[index % PROJECTS.length] },
          draft: true,
          overrideAccess: true,
          disableTransaction: true,
        }),
      ),
    );

    const { most, totalDocs } = await read(app, { project: { equals: PROJECTS[3] } }, true);

    expect(totalDocs).toBe(2);
    expect(most).toBeLessThanOrEqual(4);
  });

  it('do not double an index the app declares', async () => {
    const app = await start({}, { indexes: [{ fields: ['project', 'createdAt'] }] });
    const names = await indexNames(app);

    expect(names).toContain('project_1_createdAt_1');
    expect(names).not.toContain('project_1');
  });

  it.each([
    ['another name', { name: 'by_hand' }],
    ['other options', { sparse: true }],
  ])('leave an index made by hand with %s and still start', async (_, options) => {
    const before = await start({ connectOptions: { autoIndex: false } });

    await before.records.createIndex({ project: 1 }, options);

    const after = await start();
    const indexes = await after.records.indexes();

    expect(indexes.filter(({ key }) => 'project' in key)).toEqual([
      expect.objectContaining(options),
    ]);

    expect(indexes.map(({ name }) => name)).toContain('about.value_1');
  });

  it('start when the collection has no room for another index', async () => {
    const before = await start({ connectOptions: { autoIndex: false } });

    await before.records.createIndexes(
      Array.from({ length: 60 }, (_, index) => ({ key: { [`by_hand_${index}`]: 1 } })),
    );

    const names = await indexNames(await start());

    expect(names).toHaveLength(64);
    expect(names).toContain('about_1');
  });

  it('add nothing when autoIndex is off', async () => {
    const app = await start({ connectOptions: { autoIndex: false } });

    await app.records.insertOne({});

    expect(await indexNames(app)).toEqual(['_id_']);
  });
});
