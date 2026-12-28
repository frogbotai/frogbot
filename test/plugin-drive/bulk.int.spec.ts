import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DocID } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DriveItem } from '../../packages/plugins/plugin-drive/src/types.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { type Doc, type DriveUser, file, folder, share, signUp, staticDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const READS = ['find', 'findOne', 'count', 'findVersions'] as const;

const WRITES = ['deleteMany', 'deleteOne', 'deleteVersions'] as const;

describe('Drive trash, restore and delete of many items', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;
  let undo: (() => void)[] = [];

  const asFiles = (docs: readonly Pick<Doc, 'id'>[]): DriveItem[] =>
    docs.map(({ id }) => ({ kind: 'file', id }));

  const purge = (as: DriveUser, items: DriveItem[], mode: 'trash' | 'delete') =>
    booted.restClient.post<{ count?: number; code?: string }>(
      '/api/drive/purge',
      { items, mode },
      { headers: as.headers },
    );

  const restore = (as: DriveUser, items: DriveItem[]) =>
    booted.restClient.post<{ count?: number; code?: string }>(
      '/api/drive/restore',
      { items },
      { headers: as.headers },
    );

  const left = async (collection: 'files' | 'folders', trashed?: boolean) => {
    const { docs } = await booted.frogbot.find({
      collection,
      ...(trashed === undefined ? {} : { where: { deletedAt: { exists: trashed } } }),
      sort: 'createdAt',
      trash: true,
      depth: 0,
      pagination: false,
      overrideAccess: true,
    });

    return docs.map(({ id }) => id);
  };

  const makeFiles = async (count: number, name: string, parent?: DocID): Promise<Doc[]> => {
    const docs: Doc[] = [];

    for (let index = 0; index < count; index += 1) {
      docs.push(await file(booted, ana, { name: `${name}-${index}.txt`, parent }));
    }

    return docs;
  };

  const callsDuring = async (
    methods: readonly (keyof typeof booted.frogbot.db)[],
    run: () => Promise<unknown>,
  ) => {
    const spies = methods.map((method) => vi.spyOn(booted.frogbot.db, method as 'find'));

    await run();

    const calls = spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);

    for (const spy of spies) spy.mockRestore();

    return calls;
  };

  const addHook = (name: 'beforeOperation' | 'beforeDelete' | 'afterDelete', hook: unknown) => {
    const { hooks } = booted.frogbot.collections.files.config;
    const existing = hooks[name];

    Object.assign(hooks, { [name]: [...existing, hook] });
    undo.push(() => Object.assign(hooks, { [name]: existing }));
  };

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    ana = await signUp(booted, 'ana');
    sam = await signUp(booted, 'sam');
  });

  afterEach(() => {
    vi.restoreAllMocks();

    for (const step of undo.reverse()) step();

    undo = [];
  });

  it('checks access as often for 12 files as for 3', async () => {
    const box = await folder(booted, ana, 'Box');

    await share(booted, ana, { kind: 'folder', id: box.id }, { editors: [sam.id] });

    const few = asFiles(await makeFiles(3, 'few', box.id));
    const many = asFiles(await makeFiles(12, 'many', box.id));

    const trashing = (items: DriveItem[]) =>
      callsDuring(READS, async () =>
        expect((await purge(sam, items, 'trash')).body.count).toBe(items.length),
      );

    const restoring = (items: DriveItem[]) =>
      callsDuring(READS, async () =>
        expect((await restore(sam, items)).body.count).toBe(items.length),
      );

    expect(await trashing(many)).toBe(await trashing(few));
    expect(await restoring(many)).toBe(await restoring(few));
  });

  it('deletes 12 files with as many delete calls as 3, telling each file’s hooks', async () => {
    const few = asFiles(await makeFiles(3, 'few'));
    const many = asFiles(await makeFiles(12, 'many'));
    const operations = vi.fn(({ args }: { args: unknown }) => args);
    const deleted = vi.fn(({ doc }: { doc: unknown }) => doc);

    await purge(ana, [...few, ...many], 'trash');

    const deleting = (items: DriveItem[]) =>
      callsDuring(WRITES, async () =>
        expect((await purge(ana, items, 'delete')).body.count).toBe(items.length),
      );

    const fewCalls = await deleting(few);

    addHook('beforeOperation', operations);
    addHook('afterDelete', deleted);

    expect(await deleting(many)).toBe(fewCalls);

    const deletes = operations.mock.calls.filter(
      ([call]) => (call as unknown as { operation: string }).operation === 'delete',
    );

    expect(deletes).toHaveLength(1);
    expect(deleted).toHaveBeenCalledTimes(12);
    expect(await left('files')).toEqual([]);
  });

  it('counts a folder and what is inside it once, with repeated, number and string ids', async () => {
    const box = await folder(booted, ana, 'Box');
    const inner = await folder(booted, ana, 'Inner', box.id);
    const [deep] = await makeFiles(1, 'deep', inner.id);
    const [loose, kept] = await makeFiles(2, 'loose');

    const items: DriveItem[] = [
      { kind: 'file', id: deep.id },
      { kind: 'folder', id: inner.id },
      { kind: 'folder', id: String(box.id) },
      { kind: 'folder', id: box.id },
      { kind: 'file', id: String(loose.id) },
      { kind: 'file', id: loose.id },
    ];

    expect((await purge(ana, items, 'trash')).body).toEqual({ mode: 'trash', count: 4 });
    expect(await left('files', false)).toEqual([kept.id]);

    expect((await restore(ana, items)).body).toEqual({ count: 4 });
    expect(await left('files', true)).toEqual([]);

    await purge(ana, items, 'trash');

    expect((await purge(ana, items, 'delete')).body).toEqual({ mode: 'delete', count: 4 });
    expect(await left('files')).toEqual([kept.id]);
    expect(await left('folders')).toEqual([]);

    const stored = await readdir(staticDir);

    expect(stored).toContain(kept.filename);
    expect(stored).not.toContain(deep.filename);
    expect(stored).not.toContain(loose.filename);
  });

  it('answers for the first item that fails, and changes nothing', async () => {
    const [mine, viewed, hidden] = await makeFiles(3, 'one');
    const refused = { code: 'drive.forbidden' };
    const missing = { code: 'drive.not-found' };
    const live = { code: 'drive.invalid' };

    await share(booted, ana, { kind: 'file', id: mine.id }, { editors: [sam.id] });
    await share(booted, ana, { kind: 'file', id: viewed.id }, { viewers: [sam.id] });

    for (const [docs, trash, remove] of [
      [[mine, viewed, hidden], refused, live],
      [[mine, hidden, viewed], missing, live],
      [[viewed, hidden, mine], refused, refused],
      [[hidden, viewed, mine], missing, missing],
      [[{ id: 'abc' }], missing, missing],
      [[{ id: 'abc' }, viewed], missing, missing],
      [[viewed, { id: 'abc' }], refused, refused],
    ] as const) {
      expect((await purge(sam, asFiles(docs), 'trash')).body).toMatchObject(trash);
      expect((await purge(sam, asFiles(docs), 'delete')).body).toMatchObject(remove);
    }

    expect(await left('files', false)).toEqual([mine.id, viewed.id, hidden.id]);
  });

  it('keeps every item and stored file when one delete fails halfway', async () => {
    const box = await folder(booted, ana, 'Box');
    const inside = await makeFiles(2, 'inside', box.id);
    const loose = await makeFiles(3, 'loose');
    const items: DriveItem[] = [{ kind: 'folder', id: box.id }, ...asFiles(loose)];
    let failing = true;

    await booted.restClient.post(
      '/api/drive/mark',
      { item: { kind: 'file', id: inside[0].id }, starred: true },
      { headers: ana.headers },
    );

    await purge(ana, items, 'trash');

    addHook('beforeDelete', ({ id }: { id: DocID }) => {
      if (failing && id === loose[1].id) throw new Error('Stop here.');
    });

    expect((await purge(ana, items, 'delete')).body).toMatchObject({ code: 'drive.forbidden' });

    expect(await left('files', true)).toEqual([...inside, ...loose].map(({ id }) => id));
    expect(await left('folders', true)).toEqual([box.id]);

    expect(await readdir(staticDir)).toEqual(
      expect.arrayContaining([...inside, ...loose].map(({ filename }) => filename)),
    );

    const marks = await booted.frogbot.count({ collection: 'drive-marks', overrideAccess: true });

    expect(marks.totalDocs).toBe(1);

    failing = false;

    expect((await purge(ana, items, 'delete')).body).toEqual({ mode: 'delete', count: 6 });
  });
});
