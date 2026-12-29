import type { AccessArgs, AccessResult, FrogBotRequest, Where } from 'frogbot';
import { describe, expect, it, vi } from 'vitest';

import { canEditFolder, driveAccess } from '../../../packages/plugins/plugin-drive/src/access.js';
import type { DriveRuntime } from '../../../packages/plugins/plugin-drive/src/runtime.js';
import type { DriveItemKind } from '../../../packages/plugins/plugin-drive/src/types.js';
import { forgetVisible } from '../../../packages/plugins/plugin-drive/src/visible.js';

type Row = {
  id: number;
  folder?: number | null;
  owner?: number | null;
  viewers: number[];
  editors: number[];
  everyone: 'view' | 'edit' | null;
  deletedAt: string | null;
  filename?: string;
  original?: { filename: string };
  variants?: Record<string, { filename: string }>;
};

type VersionRow = { id: number; parent: number; version: Row };

type World = { folders: Row[]; files: Row[]; versions: Record<string, VersionRow[]> };

type Query = { collection: string; where?: Where; trash?: boolean; req: FrogBotRequest };

const PEOPLE = [1, 2, 3, 4];

const LEVELS = ['read', 'update'] as const;

const SLUGS: Record<'file' | 'folder', 'files' | 'folders'> = { file: 'files', folder: 'folders' };

const runtime = {
  filesSlug: 'files',
  foldersSlug: 'folders',
  folderField: 'folder',
  usersSlug: 'users',
} as DriveRuntime;

function valueAt(row: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], row);
}

function holds(value: unknown, operators: Record<string, unknown>): boolean {
  const values = Array.isArray(value) ? value : [value ?? null];

  return Object.entries(operators).every(([operator, wanted]) => {
    if (operator === 'exists') return (value != null) === wanted;

    if (operator === 'equals') return values.includes(wanted);

    if (operator === 'not_equals') return !values.includes(wanted);

    if (operator === 'in') return values.some((one) => (wanted as unknown[]).includes(one));

    throw new Error(`Unknown operator ${operator}`);
  });
}

function matches(row: unknown, where: Where | undefined): boolean {
  return Object.entries(where ?? {}).every(([key, value]) => {
    if (key === 'and') return (value as Where[]).every((part) => matches(row, part));

    if (key === 'or') return (value as Where[]).some((part) => matches(row, part));

    return holds(valueAt(row, key), value as Record<string, unknown>);
  });
}

function drive(world: World, { drafts = false, customID = false } = {}) {
  const rows = ({ collection, where }: Query) => {
    const docs = world[collection as 'files' | 'folders'].filter((row) => matches(row, where));

    return Promise.resolve({ docs, totalDocs: docs.length });
  };

  const live = ({ trash, ...query }: Query) =>
    rows(
      trash
        ? query
        : { ...query, where: { and: [query.where ?? {}, { deletedAt: { exists: false } }] } },
    );

  const local = vi.fn((query: Query) => {
    query.req.context = { ...query.req.context };

    return live(query);
  });

  const raw = vi.fn(rows);

  const frogbot = {
    find: local,
    count: local,
    db: {
      find: raw,
      findVersions: ({ collection, where }: Query) =>
        Promise.resolve({
          docs: world.versions[collection].filter((row) => matches(row, where)),
        }),
    },
    collections: Object.fromEntries(
      Object.values(SLUGS).map((slug) => [
        slug,
        {
          config: {
            flattenedFields: customID ? [{ name: 'id', type: 'number' }] : [],
            upload: { variants: [{ name: 'thumb' }] },
            versions: { drafts },
          },
        },
      ]),
    ),
  };

  const request = (user: number | null, collection = 'users') =>
    ({
      user: user === null ? null : { id: user, collection },
      context: {},
      frogbot,
    }) as unknown as FrogBotRequest;

  return { local, raw, request };
}

const idsOf = (world: World, slug: 'files' | 'folders') => [
  ...new Set([...world[slug], ...world.versions[slug]].map(({ id }) => id)),
];

const rules = (kind: DriveItemKind) => driveAccess(runtime, kind, undefined);

const allows = (result: AccessResult, row: unknown) =>
  typeof result === 'object' ? matches(row, result) : result;

function random(seed: number) {
  let state = seed;

  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296;
  };

  const chance = (odds: number) => next() < odds;
  const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)];

  return { chance, pick };
}

function randomWorld(seed: number): World {
  const { chance, pick } = random(seed);
  const ids = Array.from({ length: 14 }, (_, index) => index + 1);
  const some = () => PEOPLE.filter(() => chance(0.12));

  const row = (id: number, folder: number | null): Row => ({
    id,
    folder,
    owner: chance(0.4) ? pick(PEOPLE) : null,
    viewers: some(),
    editors: some(),
    everyone: chance(0.12) ? pick(['view', 'edit'] as const) : null,
    deletedAt: chance(0.2) ? '2026-12-01T00:00:00.000Z' : null,
  });

  const parent = (id: number) => {
    if (chance(0.15)) return null;

    if (chance(0.08)) return 99;

    return chance(0.1) ? pick(ids) : id === 1 ? null : Math.max(1, id - pick([1, 1, 2, 3]));
  };

  const folders = ids.map((id) => row(id, parent(id)));
  const files = ids.map((id) => ({
    ...row(id, chance(0.15) ? null : pick([...ids, 99])),
    filename: `file-${id % 11}.png`,
    original: { filename: `original-${id % 9}.png` },
    variants: { thumb: { filename: `thumb-${id % 7}.png` } },
  }));

  const versionsOf = (rows: Row[]): VersionRow[] =>
    rows.flatMap((current) =>
      Array.from({ length: pick([0, 1, 3]) }, (_, index) => ({
        id: current.id * 3 + index - 2,
        parent: current.id,
        version: { ...row(current.id, chance(0.3) ? (current.folder ?? null) : pick(ids)) },
      })),
    );

  return { folders, files, versions: { folders: versionsOf(folders), files: versionsOf(files) } };
}

function visibleByDefinition(world: World, person: number, level: 'read' | 'update', row: Row) {
  let current: Row | undefined = row;

  for (let step = 0; current && step <= world.folders.length; step += 1) {
    const { owner, viewers, editors, everyone, folder }: Row = current;

    if (owner === person || editors.includes(person) || everyone === 'edit') return true;

    if (level === 'read' && (viewers.includes(person) || everyone === 'view')) return true;

    current = world.folders.find(({ id }) => id === folder);
  }

  return false;
}

async function answers(world: World, args: Partial<AccessArgs>, kind: 'file' | 'folder') {
  const { request } = drive(world);

  return Promise.all(
    [request(1), request(2), request(3), request(4), request(1, 'api-keys'), request(null)].flatMap(
      (req) =>
        LEVELS.map(async (level) => ({
          person: req.user?.collection === 'users' ? Number(req.user.id) : undefined,
          level,
          one: await rules(kind)[level]({ req, ...args } as AccessArgs),
          list: await rules(kind)[level]({
            req: { ...req, context: {} },
            data: args.data,
          } as AccessArgs),
        })),
    ),
  );
}

describe('an access rule about one Drive item', () => {
  it('answers exactly as the rule for a list does, for every person, item, version and level', async () => {
    const seen = { allowed: 0, refused: 0 };

    for (let seed = 1; seed <= 60; seed += 1) {
      const world = randomWorld(seed);

      for (const kind of ['file', 'folder'] as const) {
        const slug = SLUGS[kind];

        for (const id of idsOf(world, slug)) {
          const saved = world.versions[slug]
            .filter((row) => row.parent === id || row.id === id)
            .map(({ version }) => version);

          const tested = [...world[slug].filter((row) => row.id === id), ...saved];

          for (const { person, level, one, list } of await answers(world, { id }, kind)) {
            for (const candidate of tested) {
              const expected = allows(list, candidate);

              expect(allows(one, candidate), `seed ${seed} ${kind} ${id} ${level}`).toBe(expected);

              if (person) {
                expect(expected).toBe(visibleByDefinition(world, person, level, candidate));
              }

              seen[expected ? 'allowed' : 'refused'] += 1;
            }
          }
        }
      }
    }

    expect(seen.allowed).toBeGreaterThan(5000);
    expect(seen.refused).toBeGreaterThan(5000);
  }, 60_000);

  it('answers the same for a stored file read by its name, its original or a smaller size', async () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const world = randomWorld(seed);

      for (const name of ['file', 'original', 'thumb']) {
        for (let index = 0; index < 11; index += 1) {
          const filename = `${name}-${index}.png`;
          const args = { data: { filename }, isReadingStaticFile: true };
          const served = world.files.filter(
            ({ filename: stored, original, variants }) =>
              stored === filename ||
              original?.filename === filename ||
              variants?.thumb.filename === filename,
          );

          for (const { level, one, list } of await answers(world, args, 'file')) {
            for (const row of served) {
              expect(allows(one, row), `seed ${seed} ${filename} ${level}`).toBe(allows(list, row));
            }
          }
        }
      }
    }
  }, 60_000);

  it('answers the same after folders move, when each move forgets what the request worked out', async () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const world = randomWorld(seed);
      const { chance, pick } = random(seed + 1000);
      const { request } = drive(world);
      const requests = PEOPLE.map((person) => request(person));

      for (let move = 0; move < 6; move += 1) {
        const moving = pick(world.folders);

        moving.folder = chance(0.2) ? null : pick(world.folders).id;
        moving.deletedAt = chance(0.2) ? '2026-12-02T00:00:00.000Z' : null;

        for (const req of requests) forgetVisible(req);

        for (const req of requests) {
          for (const { id } of world.folders) {
            const listed = await rules('folder').update({
              req: { ...req, context: {} },
            } as AccessArgs);

            const row = world.folders.find((folder) => folder.id === id);

            expect(await canEditFolder(runtime, req, id)).toBe(
              row?.deletedAt === null && allows(listed, row),
            );
          }
        }
      }
    }
  }, 60_000);
});

describe('what a rule about one Drive item reads', () => {
  const chainOf = (depth: number): Row[] =>
    Array.from({ length: depth }, (_, index) => ({
      id: index + 1,
      folder: index === 0 ? null : index,
      owner: index === 0 ? 1 : 2,
      viewers: [],
      editors: [],
      everyone: null,
      deletedAt: null,
    }));

  const world = (folders: Row[], folder: number): World => ({
    folders,
    files: [{ ...folders[0], id: 1, owner: 2, folder, filename: 'plan.pdf' }],
    versions: { files: [], folders: [] },
  });

  const others = (count: number): Row[] =>
    chainOf(count).map((row) => ({ ...row, id: row.id + 1000, folder: null, owner: 1 }));

  it('reads the folders above the item and none of the others', async () => {
    const chain = chainOf(4);
    const { local, raw, request } = drive(world([...chain, ...others(3000)], 4));
    const rowsRead = async () =>
      (
        await Promise.all([...local.mock.results, ...raw.mock.results].map(({ value }) => value))
      ).reduce((total, { docs }) => total + docs.length, 0);

    for (const args of [
      { id: 1 },
      { data: { filename: 'plan.pdf' }, isReadingStaticFile: true },
    ] as Partial<AccessArgs>[]) {
      local.mockClear();
      raw.mockClear();

      const req = request(1);
      const result = await rules('file').read({ req, ...args } as AccessArgs);

      expect(allows(result, world(chain, 4).files[0])).toBe(true);
      expect(await rowsRead()).toBe(6);

      const reads = local.mock.calls.length + raw.mock.calls.length;

      expect(reads).toBe(6);

      await rules('file').update({ req, ...args } as AccessArgs);

      expect(local.mock.calls.length + raw.mock.calls.length).toBe(reads + 1);
    }
  });

  it('ends on a chain 50 deep, a cycle and a missing folder', async () => {
    const deep = drive(world(chainOf(50), 50));

    expect(await canEditFolder(runtime, deep.request(1), 50)).toBe(true);
    expect(deep.raw.mock.calls.length + deep.local.mock.calls.length).toBeLessThan(55);

    const cycle = chainOf(3);

    cycle[0].folder = 3;

    expect(await canEditFolder(runtime, drive(world(cycle, 3)).request(1), 3)).toBe(true);
    expect(await canEditFolder(runtime, drive(world(cycle, 3)).request(3), 3)).toBe(false);

    const orphan = chainOf(1).map((row) => ({ ...row, id: 7, folder: 99, owner: 2 }));

    expect(await canEditFolder(runtime, drive(world(orphan, 7)).request(1), 7)).toBe(false);
    expect(await canEditFolder(runtime, drive(world(orphan, 7)).request(2), 7)).toBe(true);
  });

  it('uses the whole list when the request has it, for an unknown id, file names with drafts and custom ids', async () => {
    const { raw, request } = drive(world(chainOf(4), 4));
    const req = request(1);

    await rules('file').read({ req } as AccessArgs);
    await rules('file').read({ req, id: 1 } as AccessArgs);

    expect(raw).not.toHaveBeenCalled();

    const unknown = drive(world(chainOf(4), 4));

    expect(await rules('file').read({ req: unknown.request(1), id: 'abc' } as AccessArgs)).toEqual(
      await rules('file').read({ req: unknown.request(1) } as AccessArgs),
    );
    expect(unknown.raw).toHaveBeenCalledTimes(1);

    await rules('file').read({ req: unknown.request(1), id: Number.NaN } as AccessArgs);

    expect(unknown.raw).toHaveBeenCalledTimes(1);

    const drafts = drive(world(chainOf(4), 4), { drafts: true });

    await rules('file').read({
      req: drafts.request(1),
      data: { filename: 'plan.pdf' },
      isReadingStaticFile: true,
    } as AccessArgs);

    expect(drafts.raw).not.toHaveBeenCalled();

    const custom = drive(world(chainOf(4), 4), { customID: true });

    await rules('file').read({ req: custom.request(1), id: 1 } as AccessArgs);

    expect(custom.raw).not.toHaveBeenCalled();
  });

  it('tries again after a failed read', async () => {
    const { raw, request } = drive(world(chainOf(4), 4));
    const req = request(1);
    const read = () => rules('file').read({ req, id: 1 } as AccessArgs);

    raw
      .mockImplementationOnce(raw.getMockImplementation() as typeof raw)
      .mockRejectedValueOnce(new Error('database is locked'));

    await expect(read()).rejects.toThrow('database is locked');
    expect(allows(await read(), world(chainOf(4), 4).files[0])).toBe(true);
  });
});
