import type { MongooseAdapter } from '@payloadcms/db-mongodb';
import type { FlattenedField } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import { installRelationIndexes } from '../../../packages/db-mongodb/src/relationIndexes.js';

type ExistingIndex = { key: Record<string, number>; name: string; [option: string]: unknown };

const project = { name: 'project', type: 'relationship', relationTo: 'projects' };

async function connect({
  adapter = {},
  autoIndex = true,
  createIndex = vi.fn().mockResolvedValue('created'),
  drafts = false,
  existing = [],
  fields = [project],
  schemaAutoIndex,
}: {
  adapter?: Partial<MongooseAdapter>;
  autoIndex?: boolean;
  createIndex?: ReturnType<typeof vi.fn>;
  drafts?: boolean;
  existing?: ExistingIndex[] | Error;
  fields?: object[];
  schemaAutoIndex?: boolean;
} = {}) {
  const warn = vi.fn();
  const createVersionsIndex = vi.fn().mockResolvedValue('created');

  const model = (
    name: string,
    create: ReturnType<typeof vi.fn>,
    found: ExistingIndex[] | Error,
  ) => ({
    collection: {
      createIndex: create,
      indexes: () => (found instanceof Error ? Promise.reject(found) : Promise.resolve(found)),
      name,
    },
    schema: { get: () => schemaAutoIndex },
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
    collections: { tasks: model('tasks', createIndex, existing) },
    versions: { tasks: model('_tasks_versions', createVersionsIndex, []) },
    ...adapter,
  } as unknown as MongooseAdapter;

  installRelationIndexes(database);
  await database.connect!();

  const keys = (create: ReturnType<typeof vi.fn>) =>
    create.mock.calls.map(([spec]) => Object.keys(spec)[0]);

  return {
    createIndex,
    keys: keys(createIndex),
    versionKeys: keys(createVersionsIndex),
    warn,
  };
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
        { ...project, hasMany: true, index: true, relationTo: ['projects', 'teams'] },
        { ...project, localized: true },
        { ...project, virtual: 'parent.project' },
        { name: 'rows', type: 'array', flattenedFields: [project] },
        { name: 'layout', type: 'blocks', blocks: [{ flattenedFields: [project] }] },
      ],
    });

    expect(keys).toEqual([]);
  });

  it('end in _id, so an index declared for the same field later has other keys', async () => {
    expect((await connect()).createIndex.mock.calls).toEqual([[{ project: 1, _id: 1 }]]);
  });

  it.each<[string, ExistingIndex]>([
    ['single', { key: { project: 1 }, name: 'project_1' }],
    ['unique and sparse', { key: { project: 1 }, name: 'project_1', sparse: true, unique: true }],
    ['compound', { key: { project: 1, status: 1 }, name: 'project_1_status_1' }],
    ['added on an earlier start', { key: { project: 1, _id: 1 }, name: 'project_1__id_1' }],
  ])('are not added beside an index that serves the field: %s', async (_, index) => {
    expect((await connect({ existing: [index] })).keys).toEqual([]);
  });

  it.each<[string, ExistingIndex]>([
    ['starts with another field', { key: { status: 1, project: 1 }, name: 'status_1_project_1' }],
    [
      'is partial',
      { key: { project: 1, number: 1 }, name: 'project_1_number_1', partialFilterExpression: {} },
    ],
    ['is hidden', { hidden: true, key: { project: 1 }, name: 'project_1' }],
  ])('are added beside an index that %s', async (_, index) => {
    expect((await connect({ existing: [index] })).keys).toEqual(['project']);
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

  it('log the ones MongoDB refuses, once, and still add the others', async () => {
    const createIndex = vi.fn((spec: object) =>
      'project' in spec ? Promise.reject(new Error('refused')) : Promise.resolve('created'),
    );

    const { keys, warn } = await connect({
      createIndex,
      fields: [project, { ...project, name: 'parent' }],
    });

    expect(keys).toEqual(['project', 'parent']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0].msg).toContain('Could not index "project" in "tasks"');
  });

  it('still start and add them when the existing ones cannot be read', async () => {
    expect((await connect({ existing: new Error('ns does not exist') })).keys).toEqual(['project']);
  });
});
