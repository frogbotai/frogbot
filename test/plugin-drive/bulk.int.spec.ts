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

describe('Drive trash, restore and delete of many items', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;
  let failing: DocID | undefined;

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

  const readsDuring = async (run: () => Promise<unknown>) => {
    const spies = READS.map((method) => vi.spyOn(booted.frogbot.db, method as 'find'));

    await run();

    const calls = spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);

    for (const spy of spies) spy.mockRestore();

    return calls;
  };

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);

    booted.frogbot.collections.files.config.hooks.beforeDelete.push(({ id }) => {
      if (id === failing) throw new Error('Stop here.');
    });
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
    failing = undefined;
    booted.frogbot.db.bulkOperationsSingleTransaction = false;
  });

  it('checks access as often for 12 files as for 3', async () => {
    const box = await folder(booted, ana, 'Box');

    await share(booted, ana, { kind: 'folder', id: box.id }, { editors: [sam.id] });

    const few = asFiles(await makeFiles(3, 'few', box.id));
    const many = asFiles(await makeFiles(12, 'many', box.id));

    const trashing = (items: DriveItem[]) =>
      readsDuring(async () =>
        expect((await purge(sam, items, 'trash')).body.count).toBe(items.length),
      );

    const restoring = (items: DriveItem[]) =>
      readsDuring(async () => expect((await restore(sam, items)).body.count).toBe(items.length));

    expect(await trashing(many)).toBe(await trashing(few));
    expect(await restoring(many)).toBe(await restoring(few));
  });

  it('previews moving 12 files with as many reads as 3, and refuses for the first that fails', async () => {
    const box = await folder(booted, ana, 'Box');
    const target = await folder(booted, sam, 'Target');

    await share(booted, ana, { kind: 'folder', id: box.id }, { editors: [sam.id] });

    const few = asFiles(await makeFiles(3, 'few', box.id));
    const many = asFiles(await makeFiles(12, 'many', box.id));
    const [viewed, hidden] = asFiles(await makeFiles(2, 'other'));

    await share(booted, ana, { kind: 'file', id: viewed.id }, { viewers: [sam.id] });

    const preview = (items: DriveItem[]) =>
      booted.restClient.post(
        '/api/drive/move-preview',
        { items, to: target.id },
        { headers: sam.headers },
      );

    const previewing = (items: DriveItem[]) =>
      readsDuring(async () =>
        expect((await preview(items)).body).toEqual({
          gains: [],
          loses: [],
          everyone: { before: null, after: null },
        }),
      );

    expect(await previewing(many)).toBe(await previewing(few));

    for (const [items, code] of [
      [[...few, viewed, hidden], 'drive.forbidden'],
      [[...few, hidden, viewed], 'drive.not-found'],
      [[...few, viewed], 'drive.forbidden'],
    ] as const) {
      expect((await preview([...items])).body).toMatchObject({ code });
    }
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

  it('reads an id the way the database does', async () => {
    const [one] = await makeFiles(1, 'one');
    const count = typeof one.id === 'number' ? 1 : undefined;

    expect((await purge(ana, asFiles([{ id: `0${one.id}` }]), 'trash')).body.count).toBe(count);
    expect(await left('files', true)).toEqual(count ? [one.id] : []);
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

    const box = await folder(booted, ana, 'Box');

    await share(booted, ana, { kind: 'folder', id: box.id }, { viewers: [sam.id] });

    const boxed: DriveItem = { kind: 'folder', id: box.id };
    const artifact: DriveItem = { kind: 'artifact', id: 1 };

    for (const [items, first] of [
      [[boxed, ...asFiles([hidden])], refused],
      [[...asFiles([hidden]), boxed], missing],
      [[...asFiles([hidden]), artifact], missing],
      [[artifact, ...asFiles([hidden])], live],
    ] as const) {
      expect((await purge(sam, [...items], 'trash')).body).toMatchObject(first);
      expect((await restore(sam, [...items])).body).toMatchObject(first);
    }

    expect(await left('files', false)).toEqual([mine.id, viewed.id, hidden.id]);
  });

  it.each([false, true])(
    'keeps every item and stored file when one delete fails halfway, with bulkOperationsSingleTransaction %s',
    async (single) => {
      const box = await folder(booted, ana, 'Box');
      const inside = await makeFiles(2, 'inside', box.id);
      const loose = await makeFiles(3, 'loose');
      const items: DriveItem[] = [{ kind: 'folder', id: box.id }, ...asFiles(loose)];

      await booted.restClient.post(
        '/api/drive/mark',
        { item: { kind: 'file', id: inside[0].id }, starred: true },
        { headers: ana.headers },
      );

      await purge(ana, items, 'trash');

      failing = loose[1].id;
      booted.frogbot.db.bulkOperationsSingleTransaction = single;

      expect((await purge(ana, items, 'delete')).body).toMatchObject({ code: 'drive.forbidden' });

      expect(await left('files', true)).toEqual([...inside, ...loose].map(({ id }) => id));
      expect(await left('folders', true)).toEqual([box.id]);

      expect(await readdir(staticDir)).toEqual(
        expect.arrayContaining([...inside, ...loose].map(({ filename }) => filename)),
      );

      const marks = await booted.frogbot.count({ collection: 'drive-marks', overrideAccess: true });

      expect(marks.totalDocs).toBe(1);

      failing = undefined;

      expect((await purge(ana, items, 'delete')).body).toEqual({ mode: 'delete', count: 6 });
    },
  );
});
