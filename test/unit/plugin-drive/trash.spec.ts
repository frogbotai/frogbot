import type { DocID, FrogBotRequest, Where } from 'frogbot';
import { describe, expect, it, vi } from 'vitest';

import type { DriveRuntime } from '../../../packages/plugins/plugin-drive/src/runtime.js';
import {
  deleteItems,
  restoreItems,
  trashItems,
} from '../../../packages/plugins/plugin-drive/src/trash.js';
import type { DriveItem } from '../../../packages/plugins/plugin-drive/src/types.js';

type Row = { id: number; folder: number | null; deletedAt: string | null };

type Query = { collection: string; where?: Where };

const TRASHED = '2026-01-01T00:00:00.000Z';

const runtime = {
  filesSlug: 'files',
  foldersSlug: 'folders',
  folderField: 'folder',
  usersSlug: 'users',
  userHasAccessToAll: () => true,
} as unknown as DriveRuntime;

const files = (ids: number[]): DriveItem[] => ids.map((id) => ({ kind: 'file', id }));

const upTo = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === 'and') return (value as Where[]).every((part) => matches(row, part));

    const field = row[key as keyof Row];
    const rule = value as { in?: unknown[]; equals?: unknown; exists?: boolean };

    if (rule.in) return rule.in.map(String).includes(String(field));

    if (rule.exists !== undefined) return (field !== null) === rule.exists;

    return field === rule.equals;
  });
}

function drive(rows: { files?: Row[]; folders?: Row[] }) {
  const world: Record<string, Row[]> = { files: [], folders: [], ...rows };
  const find = vi.fn(({ collection, where }: Query) =>
    Promise.resolve({ docs: (world[collection] ?? []).filter((row) => matches(row, where)) }),
  );

  const findByID = vi.fn(({ collection, id }: { collection: string; id: DocID }) =>
    Promise.resolve(world[collection].find((row) => row.id === id) ?? null),
  );

  const count = vi.fn(async (query: Query) => ({ totalDocs: (await find(query)).docs.length }));

  const remove = vi.fn(({ collection, where }: Query) => {
    const gone = (world[collection] ?? []).filter((row) => matches(row, where));

    world[collection] = (world[collection] ?? []).filter((row) => !gone.includes(row));

    return Promise.resolve({ docs: gone, errors: [] });
  });

  const updateOne = vi.fn(
    ({ collection, id, data }: { collection: string; id: DocID; data: Partial<Row> }) => {
      const row = world[collection].find((one) => String(one.id) === String(id));

      return Promise.resolve(row && Object.assign(row, data));
    },
  );

  const allowed = {
    config: { flattenedFields: [], access: { update: () => true, delete: () => true } },
  };

  const req = {
    user: { id: 1, collection: 'users' },
    context: {},
    frogbot: {
      find,
      findByID,
      count,
      delete: remove,
      db: { updateOne, defaultIDType: 'number' },
      collections: { files: allowed, folders: allowed },
    },
  } as unknown as FrogBotRequest;

  const reads = () => find.mock.calls.length + findByID.mock.calls.length;

  const deletedIds = (collection: string) =>
    remove.mock.calls
      .filter(([query]) => query.collection === collection)
      .map(([{ where }]) => (where?.id as { in: DocID[] }).in);

  return { world, req, reads, deletedIds, updateOne };
}

const rowsOf = (count: number, row: Partial<Row> = {}): Row[] =>
  upTo(count).map((id) => ({ id, folder: null, deletedAt: null, ...row }));

describe('Drive trash of many items', () => {
  it.each([
    ['trash', trashItems, null],
    ['restore', restoreItems, TRASHED],
    ['delete', deleteItems, TRASHED],
  ] as const)('reads as often for 500 files as for 2 to %s them', async (_, act, deletedAt) => {
    const [few, many] = [2, 500].map((count) => drive({ files: rowsOf(count, { deletedAt }) }));

    expect(await act(runtime, few.req, files(upTo(2)))).toBe(2);
    expect(await act(runtime, many.req, files(upTo(500)))).toBe(500);

    expect(many.reads()).toBe(few.reads());
  });

  it('reads a trashed folder above many files once to restore them', async () => {
    const { req, reads, updateOne } = drive({
      folders: [{ id: 9, folder: null, deletedAt: TRASHED }],
      files: rowsOf(100, { folder: 9, deletedAt: TRASHED }),
    });

    expect(await restoreItems(runtime, req, files(upTo(100)))).toBe(101);
    expect(updateOne).toHaveBeenCalledTimes(101);
    expect(reads()).toBeLessThan(10);
  });

  it('deletes selected folders together, contents first, and nothing twice', async () => {
    const { world, req, deletedIds } = drive({
      folders: [
        { id: 1, folder: null, deletedAt: TRASHED },
        { id: 2, folder: 1, deletedAt: TRASHED },
        { id: 3, folder: null, deletedAt: TRASHED },
      ],
      files: [
        { id: 1, folder: 1, deletedAt: TRASHED },
        { id: 2, folder: 2, deletedAt: TRASHED },
        { id: 3, folder: 3, deletedAt: TRASHED },
        { id: 4, folder: null, deletedAt: TRASHED },
      ],
    });

    const selected: DriveItem[] = [
      ...files([4, 2]),
      ...[2, 1, 3, 1].map((id) => ({ kind: 'folder' as const, id })),
      { kind: 'file', id: '4' },
    ];

    expect(await deleteItems(runtime, req, selected)).toBe(7);
    expect(world).toMatchObject({ files: [], folders: [] });
    expect(deletedIds('files')).toEqual([[2], [1, 3], ['4']]);
    expect(deletedIds('folders')).toEqual([[2], [1, 3]]);
  });

  it('deletes at most 500 items in one call', async () => {
    const { req, deletedIds } = drive({
      folders: [
        { id: 1, folder: null, deletedAt: TRASHED },
        { id: 2, folder: null, deletedAt: TRASHED },
      ],
      files: rowsOf(1200, { deletedAt: TRASHED }).map((row) => ({
        ...row,
        folder: (row.id % 2) + 1,
      })),
    });

    const both = [1, 2].map((id) => ({ kind: 'folder' as const, id }));

    expect(await deleteItems(runtime, req, both)).toBe(1202);
    expect(deletedIds('files').map(({ length }) => length)).toEqual([500, 500, 200]);
  });

  it('refuses for the first item that fails, in the order asked', async () => {
    const { req, updateOne } = drive({ files: rowsOf(2) });

    await expect(trashItems(runtime, req, files([1, 7, 2]))).rejects.toMatchObject({
      code: 'drive.not-found',
    });

    await expect(deleteItems(runtime, req, files([1, 7]))).rejects.toMatchObject({
      code: 'drive.invalid',
    });

    expect(updateOne).not.toHaveBeenCalled();
  });
});
