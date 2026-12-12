import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DocID } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import {
  canRead,
  type DriveUser,
  file,
  folder,
  runJobs,
  share,
  signUp,
  staticDir,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive hardening', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;
  let blocked: DriveUser;

  const stored = (collection: 'files' | 'folders', id: DocID) =>
    booted.frogbot
      .findByID({
        collection,
        id,
        depth: 0,
        trash: true,
        showHiddenFields: true,
        overrideAccess: true,
      })
      .catch(() => undefined) as Promise<Record<string, unknown> | undefined>;

  const versionsAs = (as: DriveUser, id: DocID) =>
    booted.frogbot.findVersions({
      collection: 'files',
      where: { parent: { equals: id } },
      sort: '-updatedAt',
      depth: 0,
      user: as.doc,
      overrideAccess: false,
    });

  const upload = async (id: DocID, as: DriveUser, text: string) => {
    const filePath = path.join(staticDir, `upload-${randomUUID()}`, 'notes.txt');

    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, text);

    return booted.frogbot.update({
      collection: 'files',
      id,
      data: {},
      filePath,
      user: as.doc,
      overrideAccess: false,
    });
  };

  const bigFolder = async (name: string, size = 201) => {
    const big = await folder(booted, ana, name);
    const children = [];

    for (let index = 0; index < size; index += 1) {
      children.push(await folder(booted, ana, `Child ${index}`, big.id));
    }

    return { big, children };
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
    sam = await signUp(booted, 'sam', ['sales']);
    blocked = await signUp(booted, 'blocked', ['sales']);
  });

  it("refuses a plain folder delete that still has contents, so someone else's subfolder survives", async () => {
    const top = await folder(booted, sam, 'Top');

    await share(booted, sam, { kind: 'folder', id: top.id }, [
      { to: 'user', user: ana.id, level: 'edit' },
    ]);

    const plans = await folder(booted, ana, "Ana's plans", top.id);
    const deleted = await booted.restClient.delete(`/api/folders/${top.id}`, {
      headers: sam.headers,
    });

    expect(deleted.status).toBe(403);
    expect(await stored('folders', plans.id)).toBeDefined();
    expect(await stored('folders', top.id)).toBeDefined();

    const empty = await folder(booted, sam, 'Empty');
    const emptyDeleted = await booted.restClient.delete(`/api/folders/${empty.id}`, {
      headers: sam.headers,
    });

    expect(emptyDeleted.status).toBe(200);
  });

  it('lets a folder-shared editor list and restore versions, and gives a removed reader an empty list', async () => {
    const rae = await signUp(booted, 'rae');
    const box = await folder(booted, ana, 'Box');
    const doc = await file(booted, ana, { text: 'first', parent: box.id });

    await upload(doc.id, ana, 'second');

    await share(booted, ana, { kind: 'folder', id: box.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
      { to: 'user', user: rae.id, level: 'view' },
    ]);

    const listed = await versionsAs(sam, doc.id);

    expect(listed.docs.length).toBeGreaterThanOrEqual(2);
    expect((await versionsAs(rae, doc.id)).docs.length).toBe(listed.docs.length);

    const [latest] = listed.docs as { id: DocID }[];
    const oldest = listed.docs.at(-1) as { id: DocID };
    const restored = await booted.restClient.post(
      '/api/drive/restore-version',
      { id: doc.id, version: oldest.id, expectedVersion: latest.id },
      { headers: sam.headers },
    );

    expect(restored.status).toBe(200);

    await share(booted, ana, { kind: 'folder', id: box.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
    ]);

    expect((await versionsAs(rae, doc.id)).docs).toEqual([]);
  });

  it('never takes sha256, text or owner from a write, even on a file with no owner', async () => {
    const doc = await file(booted, ana, { text: 'real' });
    const before = await stored('files', doc.id);

    await booted.frogbot.update({
      collection: 'files',
      id: doc.id,
      data: { sha256: 'f'.repeat(64), text: 'planted', owner: sam.id },
      user: ana.doc,
      overrideAccess: false,
    });

    const after = await stored('files', doc.id);

    expect(after?.sha256).toBe(before?.sha256);
    expect(after?.text ?? null).toBe(before?.text ?? null);
    expect(after?.owner).toBe(ana.id);

    const data = Buffer.from('seeded');
    const seeded = await booted.frogbot.create({
      collection: 'files',
      data: { grants: [{ to: 'everyone', level: 'edit' }] },
      file: { data, mimetype: 'text/plain', name: 'seed.txt', size: data.byteLength },
      overrideAccess: true,
    });

    await booted.frogbot.update({
      collection: 'files',
      id: seeded.id,
      data: { owner: sam.id },
      user: sam.doc,
      overrideAccess: false,
    });

    expect((await stored('files', seeded.id))?.owner ?? null).toBeNull();
  });

  it("refuses Payload's own restore endpoint, so every restore goes through Drive's check", async () => {
    const doc = await file(booted, ana, { text: 'first' });

    await upload(doc.id, ana, 'second');

    const { docs } = await versionsAs(ana, doc.id);
    const oldest = docs.at(-1) as { id: DocID };
    const restored = await booted.restClient.post(
      `/api/files/versions/${oldest.id}`,
      {},
      { headers: ana.headers },
    );

    expect(restored.status).toBe(403);
  });

  it('marks each recompute with its own token and recomputes, not just clears, what carries it', async () => {
    const { big } = await bigFolder('Big');
    const outside = await file(booted, ana, { name: 'outside.txt' });

    await share(booted, ana, { kind: 'folder', id: big.id }, [
      { to: 'role', role: 'sales', level: 'view' },
    ]);

    const { docs } = await booted.frogbot.find({
      collection: 'drive-pending',
      depth: 0,
      overrideAccess: true,
    });

    const token = String(docs[0]?.token);

    expect(token).toMatch(new RegExp(`^${big.id}:`));

    await booted.frogbot.db.updateOne({
      collection: 'files',
      id: outside.id,
      data: { drivePending: token },
      returning: false,
    });

    await booted.frogbot.db.updateOne({
      collection: 'files',
      id: outside.id,
      data: { readers: [`user:${ana.id}`, 'role:sales'] },
      returning: false,
    });

    await runJobs(booted);

    const settled = await stored('files', outside.id);

    expect(settled?.drivePending ?? null).toBeNull();
    expect(settled?.readers).toEqual([`user:${ana.id}`]);
    expect(await canRead(booted, sam, 'files', outside.id)).toBe(false);
  });

  it('retries the recompute job', () => {
    const task = booted.payload.config.jobs.tasks?.find(({ slug }) => slug === 'drive-recompute');

    expect(task?.retries).toBe(3);
  });

  it("stops a downgraded editor from renaming inside a subtree that's still recomputing", async () => {
    const { big, children } = await bigFolder('Big');

    await share(booted, ana, { kind: 'folder', id: big.id }, [
      { to: 'role', role: 'sales', level: 'edit' },
    ]);

    await runJobs(booted);

    await share(booted, ana, { kind: 'folder', id: big.id }, [
      { to: 'role', role: 'sales', level: 'view' },
    ]);

    const renamed = await booted.restClient.patch(
      `/api/folders/${children[0].id}`,
      { name: 'Taken' },
      { headers: sam.headers },
    );

    expect(renamed.status).not.toBe(200);
    expect((await stored('folders', children[0].id))?.name).toBe('Child 0');

    const uploaded = await file(booted, sam, { name: 'in.txt', parent: children[1].id }).catch(
      () => undefined,
    );

    expect(uploaded).toBeUndefined();
  });

  it('refuses a move preview for items the caller can only view', async () => {
    const box = await folder(booted, ana, 'Box');
    const inside = await file(booted, ana, { parent: box.id });
    const mine = await folder(booted, sam, 'Mine');

    await share(booted, ana, { kind: 'folder', id: box.id }, [
      { to: 'role', role: 'sales', level: 'view' },
      { to: 'user', user: blocked.id, level: 'view' },
    ]);

    const preview = await booted.restClient.post<{ loses?: string[] }>(
      '/api/drive/move-preview',
      { items: [{ kind: 'file', id: inside.id }], to: mine.id },
      { headers: sam.headers },
    );

    expect(preview.status).toBe(403);
    expect(preview.body.loses).toBeUndefined();
  });

  it("refuses a create whose folder value it can't read, instead of filing it at the root", async () => {
    const viewOnly = await folder(booted, ana, 'Viewed');

    await share(booted, ana, { kind: 'folder', id: viewOnly.id }, [
      { to: 'user', user: sam.id, level: 'view' },
    ]);

    const data = Buffer.from('x');
    const created = await booted.frogbot
      .create({
        collection: 'files',
        data: { _h_folders: { relationTo: 'folders', value: viewOnly.id } },
        file: { data, mimetype: 'text/plain', name: 'x.txt', size: 1 },
        user: sam.doc,
        overrideAccess: false,
      })
      .catch(() => undefined);

    expect(created).toBeUndefined();
  });

  it('backfills docs saved before Drive: owner from a field, lists from the root down', async () => {
    const box = await folder(booted, ana, 'Old box');
    const inside = await file(booted, ana, { name: 'old.txt', parent: box.id });

    for (const [collection, id] of [
      ['folders', box.id],
      ['files', inside.id],
    ] as const) {
      await booted.frogbot.db.updateOne({
        collection,
        id,
        data: { owner: null },
        returning: false,
      });

      await booted.frogbot.db.updateOne({
        collection,
        id,
        data: { readers: [], editors: [] },
        returning: false,
      });
    }

    await booted.frogbot.db.updateOne({
      collection: 'files',
      id: inside.id,
      data: { name: null },
      returning: false,
    });

    expect(await canRead(booted, ana, 'files', inside.id)).toBe(false);

    await booted.frogbot.jobs.queue({
      task: 'drive-backfill',
      input: { owner: 'createdBy' },
      queue: FROGBOT_QUEUE,
      overrideAccess: true,
    });

    await runJobs(booted);

    expect((await stored('folders', box.id))?.owner).toBe(ana.id);
    expect((await stored('files', inside.id))?.owner).toBe(ana.id);
    expect((await stored('files', inside.id))?.name).toBe(inside.filename);
    expect(await canRead(booted, ana, 'files', inside.id)).toBe(true);
    expect(await canRead(booted, sam, 'files', inside.id)).toBe(false);
  });

  it('lets only the owner delete an item for good, even for an editor', async () => {
    const doc = await file(booted, ana, { name: 'anas.txt' });

    await share(booted, ana, { kind: 'file', id: doc.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
    ]);

    const refused = await booted.restClient.delete(`/api/files/${doc.id}`, {
      headers: sam.headers,
    });

    expect(refused.status).toBe(403);
    expect(await stored('files', doc.id)).toBeDefined();

    const deleted = await booted.restClient.delete(`/api/files/${doc.id}`, {
      headers: ana.headers,
    });

    expect(deleted.status).toBe(200);
  });

  it("drops a file's older versions for a viewer whose grant on the file itself is removed", async () => {
    const rae = await signUp(booted, 'rae');
    const doc = await file(booted, ana, { text: 'first' });

    await share(booted, ana, { kind: 'file', id: doc.id }, [
      { to: 'user', user: rae.id, level: 'view' },
    ]);

    await upload(doc.id, ana, 'second');

    expect((await versionsAs(rae, doc.id)).docs.length).toBeGreaterThanOrEqual(2);

    await share(booted, ana, { kind: 'file', id: doc.id }, []);

    expect((await versionsAs(rae, doc.id)).docs).toEqual([]);
    expect((await versionsAs(ana, doc.id)).docs.length).toBeGreaterThanOrEqual(3);
  });

  it('gives no owner to a file made by a user of another auth collection, and no delete', async () => {
    const outsider = { id: ana.id, email: 'bot@frogbot.local', collection: 'bots' };
    const data = Buffer.from('from a bot');
    const made = await booted.frogbot.create({
      collection: 'files',
      data: { owner: ana.id, grants: [{ to: 'everyone', level: 'edit' }] },
      file: { data, mimetype: 'text/plain', name: 'bot.txt', size: data.byteLength },
      user: outsider,
      overrideAccess: false,
    });

    expect((await stored('files', made.id))?.owner ?? null).toBeNull();

    const deleted = await booted.frogbot
      .delete({ collection: 'files', id: made.id, user: outsider, overrideAccess: false })
      .catch((error: unknown) => error);

    expect((deleted as { status?: number }).status).toBe(403);
    expect(await stored('files', made.id)).toBeDefined();
  });
});
