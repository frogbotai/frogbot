import type { MongooseAdapter } from '@payloadcms/db-mongodb';
import type { FlattenedField } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import { installRelationIndexes } from '../../../packages/db-mongodb/src/relationIndexes.js';

type DeclaredIndex = [Record<string, number>, Record<string, unknown>];

const project = { name: 'project', type: 'relationship', relationTo: 'projects' };

async function connect({
  adapter = {},
  autoIndex = true,
  createIndex = vi.fn().mockResolvedValue('created'),
  declared = [],
  drafts = false,
  fields = [project],
  schemaAutoIndex,
}: {
  adapter?: Partial<MongooseAdapter>;
  autoIndex?: boolean;
  createIndex?: ReturnType<typeof vi.fn>;
  declared?: DeclaredIndex[];
  drafts?: boolean;
  fields?: object[];
  schemaAutoIndex?: boolean;
} = {}) {
  const warn = vi.fn();
  const createVersionsIndex = vi.fn().mockResolvedValue('created');

  const model = (name: string, create: ReturnType<typeof vi.fn>, indexes: DeclaredIndex[]) => ({
    collection: { createIndex: create, name },
    schema: { get: () => schemaAutoIndex, indexes: () => indexes },
  });

  const database = {
    connect: async () => {},
    connection: { get: () => autoIndex },
    payload: {
      config: {
        collections: [
          { slug: 'tasks', flattenedFields: fields as FlattenedField[], versions: { drafts } },
        ],
      },
      logger: { warn },
    },
    collections: { tasks: model('tasks', createIndex, declared) },
    versions: { tasks: model('_tasks_versions', createVersionsIndex, []) },
    ...adapter,
  } as unknown as MongooseAdapter;

  installRelationIndexes(database);
  await database.connect!();

  const keys = (create: ReturnType<typeof vi.fn>) =>
    create.mock.calls.flatMap(([spec]) => Object.keys(spec));

  return { keys: keys(createIndex), versionKeys: keys(createVersionsIndex), warn };
}

describe('relationship indexes on MongoDB', () => {
  it('cover single relationships and uploads, also in groups and tabs', async () => {
    const { keys } = await connect({
      fields: [
        project,
        { name: 'cover', type: 'upload', relationTo: 'files' },
        { name: 'title', type: 'text' },
        { name: 'meta', type: 'group', flattenedFields: [project] },
        { name: 'details', type: 'tab', flattenedFields: [project] },
      ],
    });

    expect(keys).toEqual(['project', 'cover', 'meta.project', 'details.project']);
  });

  it('cover the value of an indexed field that points at several collections', async () => {
    const owner = { name: 'owner', type: 'relationship', relationTo: ['users', 'teams'] };

    expect((await connect({ fields: [{ ...owner, index: true }] })).keys).toEqual(['owner.value']);
    expect((await connect({ fields: [owner] })).keys).toEqual([]);
  });

  it('leave out fields with many entries per record, per locale, or without a stored value', async () => {
    const { keys } = await connect({
      fields: [
        { ...project, hasMany: true },
        { ...project, localized: true },
        { ...project, virtual: 'parent.project' },
        { name: 'rows', type: 'array', flattenedFields: [project] },
        { name: 'layout', type: 'blocks', blocks: [{ flattenedFields: [project] }] },
      ],
    });

    expect(keys).toEqual([]);
  });

  it.each<[string, DeclaredIndex]>([
    ['single', [{ project: 1 }, {}]],
    ['descending', [{ project: -1 }, {}]],
    ['unique and sparse', [{ project: 1 }, { sparse: true, unique: true }]],
    ['partial on the same field', [{ project: 1 }, { partialFilterExpression: {} }]],
    ['compound that starts with it', [{ project: 1, status: 1 }, {}]],
  ])('leave a field alone when the app declares an index: %s', async (_, index) => {
    expect((await connect({ declared: [index] })).keys).toEqual([]);
  });

  it.each<[string, DeclaredIndex]>([
    ['compound where it comes later', [{ status: 1, project: 1 }, {}]],
    ['partial compound', [{ project: 1, number: 1 }, { partialFilterExpression: {} }]],
  ])('are added when the declared index cannot serve the filter: %s', async (_, index) => {
    expect((await connect({ declared: [index] })).keys).toEqual(['project']);
  });

  it('cover the versions a list of drafts reads, and no other versions', async () => {
    expect((await connect({ drafts: true })).versionKeys).toEqual(['version.project']);
    expect((await connect()).versionKeys).toEqual([]);
  });

  it('follow autoIndex, unless ensureIndexes asks for every index', async () => {
    expect((await connect({ autoIndex: false })).keys).toEqual([]);
    expect((await connect({ schemaAutoIndex: false })).keys).toEqual([]);
    expect((await connect({ adapter: { url: false } })).keys).toEqual([]);

    expect((await connect({ autoIndex: false, adapter: { ensureIndexes: true } })).keys).toEqual([
      'project',
    ]);
  });

  it('log a failure instead of stopping startup', async () => {
    const { warn } = await connect({
      createIndex: vi.fn().mockRejectedValue(new Error('too many indexes')),
    });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0].msg).toContain('"project" in "tasks"');
  });
});
