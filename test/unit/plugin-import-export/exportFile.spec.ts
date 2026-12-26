import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { FrogBotConfig } from 'frogbot';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { importExportPlugin as enginePlugin } from '../../../packages/plugins/plugin-import-export/node_modules/@payloadcms/plugin-import-export/dist/index.js';
import { importExportPlugin } from '../../../packages/plugins/plugin-import-export/src/index.js';

type Doc = Record<string, unknown>;

type Hook = (args: Record<string, unknown>) => unknown;

type Batch = { batchNumber: number; data: Doc[]; format: string };

type Setup = {
  data?: Doc;
  docs: Doc[];
  failAtPage?: number;
  hooks?: { after?: (args: Batch) => void; before?: (args: Batch) => Doc[] };
  limit?: number;
};

type SavedFile = { data: Buffer; name: string; size: number; tempFilePath?: string };

const fields = [
  { name: 'title', type: 'text' },
  { name: 'tags', type: 'text', hasMany: true },
  { name: 'user', type: 'text' },
  { name: 'createdAt', type: 'date' },
];

function target({ hooks, limit }: Setup) {
  return { slug: 'posts', export: { batchSize: 2, disableJobsQueue: true, hooks, limit } };
}

function config() {
  return { secret: 'test', db: {}, collections: [{ slug: 'posts', fields: [...fields] }] };
}

function engine(setup: Setup) {
  const options = { collections: [target(setup)] };

  return enginePlugin(options)(
    config() as unknown as Parameters<ReturnType<typeof enginePlugin>>[0],
  );
}

function frogbot(setup: Setup) {
  const options = { collections: [target(setup)] };

  return importExportPlugin(options)(config() as unknown as FrogBotConfig);
}

function createRequest({ docs, failAtPage }: Setup, posts: object) {
  const collections = { posts: { config: posts } };
  const find = vi.fn(({ limit, page }: { limit: number; page: number }) => {
    if (page === failAtPage) return Promise.reject(new Error('The database went away.'));

    const start = (page - 1) * 2;

    return Promise.resolve({
      docs: docs.slice(start, start + limit),
      hasNextPage: start + limit < docs.length,
    });
  });

  return {
    context: {} as Doc,
    file: undefined as SavedFile | undefined,
    frogbot: { collections, logger: { warn: vi.fn() } },
    payload: {
      collections,
      config: { collections: [posts] },
      count: () => Promise.resolve({ totalDocs: docs.length }),
      find,
      findByID: () => Promise.resolve({ id: 1 }),
      logger: { error: vi.fn() },
    },
    user: { collection: 'users', id: 1 },
  };
}

async function save(build: typeof engine | typeof frogbot, setup: Setup) {
  const { collections } = (await build(setup)) as unknown as {
    collections: { hooks: { beforeOperation: Hook[] }; slug: string }[];
  };

  const posts = {
    ...collections.find(({ slug }) => slug === 'posts'),
    flattenedFields: fields.map((field) => ({ ...field })),
    versions: { drafts: true },
  };

  const exports = collections.find(({ slug }) => slug === 'exports')!;
  const req = createRequest(setup, posts);

  let args: unknown = {
    data: { collectionSlug: 'posts', format: 'csv', name: 'run', ...setup.data },
  };

  for (const hook of exports.hooks.beforeOperation) {
    args = (await hook({ args, collection: exports, operation: 'create', req })) ?? args;
  }

  const file = req.file!;

  return {
    file,
    req,
    text: file.tempFilePath ? await readFile(file.tempFilePath, 'utf8') : file.data.toString(),
  };
}

const awkward: Doc[] = [
  { id: 1, title: 'plain', tags: ['a'], createdAt: '2026-01-01' },
  { id: 2, title: '=SUM(A1)', tags: [], user: null, createdAt: 'x' },
  { id: 3, title: 'quote " comma , line\nbreak \u2028 end', tags: ['a', '-b', 'c'] },
  { id: 4, title: '\ttab', user: { name: 'Ana', age: -3 }, extra: true, other: false },
  { id: 5, title: '😀 é', tags: ['x', 'y', 'z', 'w'], user_email: 'a@b.c', late_2_x: 1.5 },
  { id: 6, title: undefined, createdAt: new Date(5), big: 'line\r', nested: [{ a: [1, 2] }] },
  { id: 7, title: '', user: { name: '＝1' } },
];

const setups: Record<string, Setup> = {
  'every awkward value': { docs: awkward },
  'no rows': { docs: [] },
  'one row': { docs: awkward.slice(0, 1) },
  'selected fields': { docs: awkward, data: { fields: ['user', 'title', 'tags'] } },
  'a field that does not exist': { docs: awkward, data: { fields: ['nothing'] } },
  'a limit inside a batch': { docs: awkward, data: { limit: 3 } },
  'a collection limit': { docs: awkward, limit: 5 },
  'a before hook that drops and adds columns': {
    docs: awkward,
    hooks: {
      before: ({ batchNumber, data }) =>
        data.map(({ id, tags_0 }) => ({
          id,
          tags_0,
          [`added_${batchNumber}`]: batchNumber === 2 ? new Date(7) : { toJSON: () => `=${id}` },
          ratio: Number.NaN,
        })),
    },
  },
  'a before hook that drops every row': { docs: awkward, hooks: { before: () => [] } },
  'an after hook that changes the rows': {
    docs: awkward,
    hooks: { after: ({ data }) => data.forEach((row) => (row.title = 'seen')) },
  },
};

describe('saving an export', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'frogbot-export-spec-'));
    vi.stubEnv('TMPDIR', folder);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
  });

  it.each(['csv', 'json'])('keeps the rows of a %s file out of memory', async (format) => {
    const { file, req } = await save(frogbot, { docs: awkward, data: { format } });

    expect(req.payload.find).toHaveBeenCalledTimes(4);
    expect(file.data).toHaveLength(0);
    expect(file.tempFilePath).toContain(folder);
    expect(await readdir(folder)).toEqual([path.basename(file.tempFilePath!)]);
  });

  describe.each(Object.entries(setups))('with %s', (_name, setup) => {
    it.each(['csv', 'json'])('writes the same %s as the engine', async (format) => {
      const withFormat = { ...setup, data: { ...setup.data, format } };
      const [expected, saved] = [await save(engine, withFormat), await save(frogbot, withFormat)];

      expect(saved.text).toBe(expected.text);
      expect(saved.file.size).toBe(expected.file.size);
      expect(saved.file.name).toBe(expected.file.name);
    });
  });

  it('runs both hooks once per batch, outside the export', async () => {
    const calls: string[] = [];
    const log = (name: string) => (args: Batch) => {
      calls.push(`${name} ${args.batchNumber}: ${args.data.length}`);

      return args.data;
    };

    await save(frogbot, { docs: awkward, hooks: { before: log('before'), after: log('after') } });

    expect(calls).toEqual([
      'before 1: 2',
      'after 1: 2',
      'before 2: 2',
      'after 2: 2',
      'before 3: 2',
      'after 3: 2',
      'before 4: 1',
      'after 4: 1',
    ]);
  });

  it.each(['csv', 'json'])('leaves no file when a %s export fails half way', async (format) => {
    const failing = save(frogbot, { docs: awkward, data: { format }, failAtPage: 3 });

    await expect(failing).rejects.toThrow('The database went away.');
    expect(await readdir(folder)).toEqual([]);
  });

  it('builds the file in memory when the temp folder cannot be written', async () => {
    vi.stubEnv('TMPDIR', path.join(folder, 'missing'));

    const saved = await save(frogbot, { docs: awkward });

    expect(saved.file.tempFilePath).toBeUndefined();
    expect(saved.text).toBe((await save(engine, { docs: awkward })).text);
    expect(saved.req.frogbot.logger.warn).toHaveBeenCalledOnce();
  });

  it('keeps exports that run at the same time apart', async () => {
    const other = [{ id: 9, title: 'other', onlyHere: 1 }];
    const saved = await Promise.all(
      [awkward, other, awkward].map((docs) => save(frogbot, { docs })),
    );

    const expected = [awkward, other, awkward].map(
      async (docs) => (await save(engine, { docs })).text,
    );

    expect(saved.map(({ text }) => text)).toEqual(await Promise.all(expected));
  });
});
