import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DocID } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';
import { createPayloadRequest } from 'payload';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adoptPage,
  queueAdopt,
  runAdopt,
} from '../../../packages/plugins/plugin-drive/src/adopt.js';
import type { DriveRuntime } from '../../../packages/plugins/plugin-drive/src/runtime.js';
import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { canRead, type Doc, type DriveUser, file, folder, runJobs, signUp } from '../shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Kind = 'files' | 'folders';

const runtime: DriveRuntime = {
  filesSlug: 'files',
  foldersSlug: 'folders',
  artifactKinds: [],
  hideFilesCollection: false,
  folderField: '_h_folders',
  usersSlug: 'users',
};

describe('Drive adopts the items saved before it', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let bea: DriveUser;
  let cara: DriveUser;
  let queuedOnBoot: string[];

  const stored = async (collection: Kind, id: DocID) =>
    (await booted.frogbot.db.findOne({ collection, where: { id: { equals: id } } })) as Doc;

  const versionCount = async (id: DocID) =>
    (
      await booted.frogbot.findVersions({
        collection: 'files',
        where: { parent: { equals: id } },
        depth: 0,
        overrideAccess: true,
      })
    ).totalDocs;

  const preDrive = async (collection: Kind, id: DocID, extra: Record<string, unknown> = {}) => {
    await booted.frogbot.db.updateOne({
      collection,
      id,
      data: {
        driveStamped: null,
        owner: null,
        ...(collection === 'files' ? { name: null } : {}),
        ...extra,
      },
      returning: false,
    });

    if (collection !== 'files') return;

    const { docs } = await booted.frogbot.db.findVersions({
      collection,
      where: { parent: { equals: id } },
      pagination: false,
    });

    for (const row of docs as { id: DocID; version: Record<string, unknown> }[]) {
      await booted.frogbot.db.updateVersion({
        collection,
        id: row.id,
        versionData: {
          version: { ...row.version, owner: null, everyone: null, driveStamped: null, ...extra },
        },
        returning: false,
      });
    }
  };

  const listedVersions = async (as: DriveUser, id: DocID) =>
    (
      await booted.frogbot.findVersions({
        collection: 'files',
        where: { parent: { equals: id } },
        depth: 0,
        user: as.doc,
        overrideAccess: false,
      })
    ).totalDocs;

  const boot = async () => {
    for (const collection of ['folders', 'files']) {
      await booted.frogbot.jobs.queue({
        task: 'drive-adopt',
        queue: FROGBOT_QUEUE,
        input: { collection },
        overrideAccess: true,
      });
    }

    await runJobs(booted);
  };

  const adoptLines = (info: { mock: { calls: unknown[][] } }) =>
    info.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('[plugin-drive]'));

  const versionDates = async (id: DocID) =>
    (
      (
        await booted.frogbot.db.findVersions({
          collection: 'files',
          where: { parent: { equals: id } },
          sort: '-updatedAt',
          pagination: false,
        })
      ).docs as { id: DocID; updatedAt: string }[]
    ).map((row) => [String(row.id), new Date(row.updatedAt).toISOString()]);

  const systemReq = async () =>
    Object.assign(await createPayloadRequest({ payload: booted.payload }), {
      frogbot: booted.frogbot,
    });

  const scriptFile = (name: string) =>
    booted.frogbot.create({
      collection: 'files',
      data: {},
      file: { data: Buffer.from('x'), mimetype: 'text/plain', name, size: 1 },
      overrideAccess: true,
    });

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'plugin-drive-adopt');

    const { docs } = await booted.payload.find({
      collection: 'payload-jobs',
      where: { taskSlug: { equals: 'drive-adopt' } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    });

    queuedOnBoot = docs.map((doc) => String((doc.input as { collection?: string }).collection));
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    ana = await signUp(booted, 'ana');
    bea = await signUp(booted, 'bea');
    cara = await signUp(booted, 'cara');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('queues the fill for both Drive collections on boot', () => {
    expect(queuedOnBoot.sort()).toEqual(['files', 'folders']);
  });

  it('fills one page per minute check, so a large library does not keep a server busy after it starts', () => {
    const task = booted.payload.config.jobs.tasks?.find(({ slug }) => slug === 'drive-adopt');

    expect(task?.concurrency).toMatchObject({ supersedes: true });
  });

  it('stamps every item saved after Drive, including a script save with no user', async () => {
    const mine = await file(booted, ana, { name: 'mine.txt' });
    const box = await folder(booted, ana, 'Box');
    const script = await scriptFile('script.txt');

    expect((await stored('files', mine.id)).driveStamped).toBe(true);
    expect((await stored('folders', box.id)).driveStamped).toBe(true);
    expect((await stored('files', script.id)).driveStamped).toBe(true);
  });

  it('gives an old file its uploader, its filename, and leaves updatedAt and versions alone', async () => {
    const old = await file(booted, ana, { name: 'old.txt' });

    await preDrive('files', old.id);

    const before = await stored('files', old.id);
    const versions = await versionCount(old.id);

    expect(await canRead(booted, ana, 'files', old.id)).toBe(false);

    await boot();

    const after = await stored('files', old.id);

    expect(after.owner).toEqual(ana.id);
    expect(after.name).toBe('old.txt');
    expect(after.everyone ?? null).toBeNull();
    expect(after.driveStamped).toBe(true);
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(await versionCount(old.id)).toBe(versions);
    expect(await canRead(booted, ana, 'files', old.id)).toBe(true);
    expect(await canRead(booted, bea, 'files', old.id)).toBe(false);
    expect(await listedVersions(ana, old.id)).toBe(versions);
  });

  it('gives an old item with no usable author to the first user, and opens it to nobody else', async () => {
    const anonymous = await scriptFile('anonymous.txt');
    const member = await booted.frogbot.create({
      collection: 'members',
      data: { email: 'mo@frogbot.local', password: 'mo-password' },
      overrideAccess: true,
    });

    const byMember = await file(booted, ana, { name: 'member.txt' });

    await preDrive('files', anonymous.id);

    await preDrive('files', byMember.id, {
      createdBy: { relationTo: 'members', value: member.id },
      updatedBy: { relationTo: 'members', value: member.id },
    });

    await boot();

    for (const id of [anonymous.id, byMember.id]) {
      const after = await stored('files', id);

      expect(after.owner).toEqual(ana.id);
      expect(after.everyone ?? null).toBeNull();
      expect(await canRead(booted, ana, 'files', id)).toBe(true);
      expect(await listedVersions(ana, id)).toBeGreaterThan(0);
      expect(await canRead(booted, bea, 'files', id)).toBe(false);
    }
  });

  it('gives an old item with no createdBy its updatedBy as owner', async () => {
    const old = await file(booted, ana, { name: 'edited.txt' });

    await preDrive('files', old.id, {
      createdBy: null,
      updatedBy: { relationTo: 'users', value: bea.id },
    });

    await boot();

    expect((await stored('files', old.id)).owner).toEqual(bea.id);
    expect(await canRead(booted, bea, 'files', old.id)).toBe(true);
    expect(await canRead(booted, ana, 'files', old.id)).toBe(false);
  });

  it('changes nothing while the app has no user, and fixes the items once one signs up', async () => {
    const old = await scriptFile('before-users.txt');

    await preDrive('files', old.id);

    for (const user of [ana, bea, cara]) {
      await booted.frogbot.delete({ collection: 'users', id: user.id, overrideAccess: true });
    }

    await boot();

    expect((await stored('files', old.id)).driveStamped ?? null).toBeNull();

    const dan = await signUp(booted, 'dan');

    await boot();

    expect((await stored('files', old.id)).owner).toEqual(dan.id);
    expect((await stored('files', old.id)).driveStamped).toBe(true);
  });

  it('fixes an old folder, and an old file inside it by its own fields', async () => {
    const box = await folder(booted, ana, 'Old box');
    const inside = await file(booted, ana, { name: 'inside.txt', parent: box.id });

    await preDrive('folders', box.id);
    await preDrive('files', inside.id);
    await boot();

    expect((await stored('folders', box.id)).owner).toEqual(ana.id);
    expect((await stored('folders', box.id)).driveStamped).toBe(true);
    expect((await stored('files', inside.id)).owner).toEqual(ana.id);
    expect(await canRead(booted, ana, 'folders', box.id)).toBe(true);
    expect(await canRead(booted, ana, 'files', inside.id)).toBe(true);
  });

  it('keeps an owner or sharing an old item already has', async () => {
    const owned = await file(booted, ana, { name: 'owned.txt' });
    const shared = await scriptFile('shared.txt');

    await booted.frogbot.db.updateOne({
      collection: 'files',
      id: owned.id,
      data: { driveStamped: null, owner: bea.id, name: 'Kept name' },
      returning: false,
    });

    await preDrive('files', shared.id, { everyone: 'edit' });
    await boot();

    const keptOwner = await stored('files', owned.id);
    const keptSharing = await stored('files', shared.id);

    expect(keptOwner.owner).toEqual(bea.id);
    expect(keptOwner.name).toBe('Kept name');
    expect(keptOwner.everyone ?? null).toBeNull();
    expect(keptSharing.everyone).toBe('edit');
    expect(keptSharing.driveStamped).toBe(true);
  });

  it('leaves a file a script saves after Drive started hidden and ownerless', async () => {
    const later = await scriptFile('later.txt');

    await boot();

    const after = await stored('files', later.id);

    expect(after.owner ?? null).toBeNull();
    expect(after.everyone ?? null).toBeNull();
    expect(await canRead(booted, ana, 'files', later.id)).toBe(false);
  });

  it('logs one line when it fixes something, and a second boot changes and logs nothing', async () => {
    const old = await file(booted, ana, { name: 'old.txt' });

    await preDrive('files', old.id);

    const info = vi.spyOn(booted.frogbot.logger, 'info');

    await boot();

    const lines = info.mock.calls.filter(([line]) => String(line).includes('[plugin-drive]'));

    expect(lines).toHaveLength(1);
    expect(String(lines[0][0])).toContain("'files'");

    const before = await stored('files', old.id);

    info.mockClear();
    await boot();

    expect(info.mock.calls.filter(([line]) => String(line).includes('[plugin-drive]'))).toEqual([]);
    expect(await stored('files', old.id)).toEqual(before);
  });

  it('reports what one page fixed, and that no page follows a short one', async () => {
    const old = await file(booted, ana, { name: 'old.txt' });

    await preDrive('files', old.id);

    const page = await adoptPage(runtime, await systemReq(), 'files');

    expect(page).toEqual({ more: false, counts: { owned: 1, toFirstUser: 0, named: 1 } });
  });

  it('leaves the same result when two runs fix the same items at once', async () => {
    const ids: DocID[] = [];

    for (const name of ['a.txt', 'b.txt', 'c.txt']) {
      const old = await file(booted, ana, { name });

      await preDrive('files', old.id);
      ids.push(old.id);
    }

    const anonymous = await scriptFile('anonymous.txt');

    await preDrive('files', anonymous.id);

    const [first, second] = [await systemReq(), await systemReq()];

    await Promise.all([adoptPage(runtime, first, 'files'), adoptPage(runtime, second, 'files')]);

    for (const id of ids) {
      expect((await stored('files', id)).owner).toEqual(ana.id);
    }

    expect((await stored('files', anonymous.id)).owner).toEqual(ana.id);
    expect((await stored('files', anonymous.id)).everyone ?? null).toBeNull();
  });

  it.runIf(process.env.FROGBOT_DATABASE === 'mongodb')(
    'fixes an old MongoDB document whose stamp is missing as well as one whose stamp is null',
    async () => {
      const missing = await file(booted, ana, { name: 'missing.txt' });
      const nulled = await file(booted, ana, { name: 'nulled.txt' });

      await preDrive('files', nulled.id);
      await preDrive('files', missing.id);

      const model = (
        booted.payload.db as unknown as {
          collections: Record<
            string,
            { collection: { updateOne: (...args: unknown[]) => unknown } }
          >;
        }
      ).collections.files;

      await model.collection.updateOne(
        { name: null, filename: 'missing.txt' },
        {
          $unset: { driveStamped: '' },
        },
      );

      await boot();

      for (const id of [missing.id, nulled.id]) {
        expect((await stored('files', id)).owner).toEqual(ana.id);
      }
    },
  );

  it('gives an ownerless old file or folder shared with viewers or editors to the first user, closed to everyone else', async () => {
    const shared = await booted.frogbot.create({
      collection: 'files',
      data: { viewers: [bea.id] },
      file: { data: Buffer.from('x'), mimetype: 'text/plain', name: 'shared.txt', size: 1 },
      overrideAccess: true,
    });

    const box = await booted.frogbot.create({
      collection: 'folders',
      data: { name: 'Team', editors: [bea.id] },
      overrideAccess: true,
    });

    const inside = await file(booted, bea, { name: 'inside.txt', parent: box.id });

    await preDrive('files', shared.id, { viewers: [bea.id] });
    await preDrive('folders', box.id);
    await boot();

    expect((await stored('files', shared.id)).owner).toEqual(ana.id);
    expect((await stored('folders', box.id)).owner).toEqual(ana.id);
    expect((await stored('files', shared.id)).everyone ?? null).toBeNull();
    expect((await stored('folders', box.id)).everyone ?? null).toBeNull();
    expect((await stored('files', shared.id)).driveStamped).toBe(true);
    expect(await canRead(booted, bea, 'files', shared.id)).toBe(true);
    expect(await canRead(booted, cara, 'files', shared.id)).toBe(false);
    expect(await canRead(booted, cara, 'files', inside.id)).toBe(false);
  });

  it('keeps each version of an old file its updatedAt and its order', async () => {
    const old = await file(booted, ana, { name: 'old.txt' });

    for (const text of ['two', 'three']) {
      await booted.frogbot.update({
        collection: 'files',
        id: old.id,
        data: { name: text },
        user: ana.doc,
        overrideAccess: false,
      });
    }

    await preDrive('files', old.id);

    const { docs } = await booted.frogbot.db.findVersions({
      collection: 'files',
      where: { parent: { equals: old.id } },
      sort: 'createdAt',
      pagination: false,
    });

    for (const [index, row] of (
      docs as { id: DocID; version: Record<string, unknown> }[]
    ).entries()) {
      await booted.frogbot.db.updateVersion({
        collection: 'files',
        id: row.id,
        versionData: { version: row.version, updatedAt: `2021-0${index + 1}-01T00:00:00.000Z` },
        returning: false,
      });
    }

    const before = await versionDates(old.id);

    expect(before.length).toBeGreaterThan(1);

    await boot();

    expect(await versionDates(old.id)).toEqual(before);
  });

  it('gives an old file whose uploader was deleted to the first user instead of a dead owner', async () => {
    const gone = await signUp(booted, 'gone');
    const old = await file(booted, gone, { name: 'orphan.txt' });

    await preDrive('files', old.id);
    await booted.frogbot.delete({ collection: 'users', id: gone.id, overrideAccess: true });
    await boot();

    const after = await stored('files', old.id);

    expect(after.owner).toEqual(ana.id);
    expect(after.everyone ?? null).toBeNull();
  });

  it('counts every page in its one log line when a server boots between pages', async () => {
    await runJobs(booted);

    for (let index = 0; index <= 500; index++) {
      await booted.frogbot.db.create({
        collection: 'files',
        data: {
          filename: `old-${index}.txt`,
          mimeType: 'text/plain',
          filesize: 1,
          createdBy: { relationTo: 'users', value: ana.id },
        },
        returning: false,
      });
    }

    const info = vi.spyOn(booted.frogbot.logger, 'info');

    await runAdopt(runtime, await systemReq(), { collection: 'files' });
    await queueAdopt(runtime, booted.frogbot);
    await runJobs(booted);
    await runJobs(booted);

    const lines = adoptLines(info);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('501 got their author as owner');
  }, 240_000);
});
