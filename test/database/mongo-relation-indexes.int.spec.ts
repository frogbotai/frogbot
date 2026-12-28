import { type Args, isMongooseAdapter, mongooseAdapter } from '@frogbotai/db-mongodb';
import { BasePayload, buildConfig, type CollectionConfig, type Payload, type Where } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { testDatabaseName } from '../__helpers/shared/testPorts.js';

const url = `mongodb://localhost:27018/${testDatabaseName('frogbot-test-relation')}?directConnection=true&replicaSet=rs0`;

const OURS = 'frogbot_relation_project';
const UNIQUE = { sparse: true, unique: true };

const project = (options: { index?: true; name?: string; unique?: true } = {}) => ({
  name: 'project',
  type: 'relationship' as const,
  relationTo: 'projects',
  ...options,
});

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
              project(),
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
        const id = PROJECTS[index % PROJECTS.length];

        return payload.db.create({
          collection: 'tasks',
          data: { project: id, about: { relationTo: 'projects', value: id } },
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

  it.each<[string, Partial<CollectionConfig>, string, object]>([
    ['indexed', { fields: [project({ index: true })] }, 'project_1', {}],
    ['unique', { fields: [project({ unique: true })] }, 'project_1', UNIQUE],
    [
      'a one-field unique index',
      { indexes: [{ fields: ['project'], unique: true }] },
      'project_1',
      {},
    ],
    [
      'the start of a compound index',
      { indexes: [{ fields: ['project', 'createdAt'] }] },
      'project_1_createdAt_1',
      {},
    ],
  ])(
    'give way when the app declares it as %s, now or later',
    async (_, collection, name, options) => {
      const fields = [project()];

      for (const step of [{}, collection, collection, {}]) {
        const { records } = await start({}, { fields, ...step });

        const found = (await records.indexes()).filter(({ key }) => 'project' in key);

        if (found.some((index) => index.name === name)) {
          expect(found).toEqual([expect.objectContaining({ name, ...options })]);
        } else {
          expect(found.map((index) => index.name)).toEqual([OURS]);
          expect(step).toEqual({});
        }
      }

      const last = await start({}, { fields });

      await last.records.dropIndex(name);

      expect(await indexNames(await start({}, { fields }))).toContain(OURS);
    },
  );

  it('leave an index made by hand and still start', async () => {
    const before = await start({ connectOptions: { autoIndex: false } });

    await before.records.createIndex({ project: 1 }, { name: 'by_hand' });

    const names = await indexNames(await start());

    expect(names).toContain('by_hand');
    expect(names).not.toContain(OURS);
    expect(names).toContain('frogbot_relation_about.value');
  });

  it('never take the room of indexes the app declares later', async () => {
    const links = Array.from({ length: 70 }, (_, index) => project({ name: `link${index}` }));

    const texts = (length: number) =>
      Array.from({ length }, (_, index) => ({
        name: `text${index}`,
        type: 'text' as const,
        index: true,
      }));

    for (const count of [0, 8, 16, 24]) {
      const names = await indexNames(await start({}, { fields: [...links, ...texts(count)] }));

      expect(names).toHaveLength(56);
      expect(names.filter((name) => name?.startsWith('text'))).toHaveLength(count);
    }
  });

  it('add nothing when autoIndex is off', async () => {
    const app = await start({ connectOptions: { autoIndex: false } });

    await app.records.insertOne({});

    expect(await indexNames(app)).toEqual(['_id_']);
  });
});
