import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DriveBrowseResult } from '@frogbotai/plugin-drive';
import { FROGBOT_QUEUE } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { type Doc, type DriveUser, file, folder, runJobs, share, signUp } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive page endpoints', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;

  const browse = (as: DriveUser, query = '') =>
    booted.restClient.get<DriveBrowseResult & { code?: string }>(`/api/drive/browse${query}`, {
      headers: as.headers,
    });

  const names = async (as: DriveUser, query = '') =>
    (await browse(as, query)).body.items.map(({ kind, name }) => `${kind}:${name}`);

  const post = <T = Record<string, unknown>>(as: DriveUser, route: string, body: unknown) =>
    booted.restClient.post<T & { code?: string }>(`/api/drive/${route}`, body, {
      headers: as.headers,
    });

  const item = (kind: 'file' | 'folder', doc: Doc) => ({ kind, id: doc.id });

  const deletedAt = async (collection: 'files' | 'folders', id: Doc['id']) =>
    (
      await booted.frogbot.findByID({
        collection,
        id,
        depth: 0,
        trash: true,
        overrideAccess: true,
      })
    ).deletedAt ?? null;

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

  it('hides the files collection from the sidebar but keeps its edit and upload pages', () => {
    const { admin } = booted.payload.collections.files.config;

    expect(admin.group).toBe(false);
    expect(admin.hidden).toBeFalsy();
  });

  it('lists what the person owns at the root, and what others shared with them under shared', async () => {
    const plans = await folder(booted, ana, 'Plans');

    await file(booted, ana, { name: 'inside.txt', parent: plans.id });
    await folder(booted, sam, 'Sam folder');

    const memo = await file(booted, ana, { name: 'memo.txt' });

    await share(booted, ana, item('folder', plans), { viewers: [sam.id] });
    await share(booted, ana, item('file', memo), { editors: [sam.id] });

    expect(await names(sam)).toEqual(['folder:Sam folder']);
    expect(await names(sam, '?view=shared')).toEqual(['folder:Plans', 'file:memo.txt']);
    expect(await names(ana, '?view=shared')).toEqual([]);
    expect((await browse(sam, '?view=nope')).status).toBe(400);
  });

  it('stars items and lists recent and starred per person, newest first', async () => {
    const plans = await folder(booted, ana, 'Plans');
    const a = await file(booted, ana, { name: 'a.txt' });
    const b = await file(booted, ana, { name: 'b.txt' });

    expect((await post(ana, 'mark', { item: item('file', a), opened: true })).status).toBe(200);
    expect((await post(ana, 'mark', { item: item('file', b), opened: true })).status).toBe(200);
    expect((await post(ana, 'mark', { item: item('folder', plans), starred: true })).status).toBe(
      200,
    );

    expect(await names(ana, '?view=recent')).toEqual(['file:b.txt', 'file:a.txt']);
    expect(await names(ana, '?view=starred')).toEqual(['folder:Plans']);
    expect(await names(sam, '?view=starred')).toEqual([]);
    expect((await browse(ana, '?view=recent&sort=size')).status).toBe(400);

    const root = await browse(ana);

    expect(root.body.items.find(({ name }) => name === 'Plans')?.starred).toBe(true);
    expect(root.body.items.find(({ name }) => name === 'b.txt')?.openedAt).toEqual(
      expect.any(String),
    );

    const denied = await post(sam, 'mark', { item: item('file', a), starred: true });

    expect(denied.status).toBe(404);
    expect((await post(ana, 'mark', { item: item('file', a) })).status).toBe(400);

    await post(ana, 'mark', { item: item('folder', plans), starred: false });

    expect(await names(ana, '?view=starred')).toEqual([]);
  });

  it('trashes a folder with its contents, lists only the folder in the trash, and restores the same subtree', async () => {
    const top = await folder(booted, ana, 'Top');
    const inner = await folder(booted, ana, 'Inner', top.id);
    const kept = await file(booted, ana, { name: 'kept.txt', parent: inner.id });
    const early = await file(booted, ana, { name: 'early.txt', parent: top.id });

    await post(ana, 'purge', { items: [item('file', early)], mode: 'trash' });

    const trashed = await post<{ count: number }>(ana, 'purge', {
      items: [item('folder', top)],
      mode: 'trash',
    });

    expect(trashed.status).toBe(200);
    expect(trashed.body.count).toBe(3);
    expect(await deletedAt('files', kept.id)).toEqual(await deletedAt('folders', top.id));
    expect(await names(ana, '?view=trash')).toEqual(['folder:Top', 'file:early.txt']);
    expect(await names(ana)).toEqual([]);

    const restored = await post<{ count: number }>(ana, 'restore', {
      items: [item('folder', top)],
    });

    expect(restored.body.count).toBe(3);
    expect(await names(ana, `?folder=${inner.id}`)).toEqual(['file:kept.txt']);
    expect(await deletedAt('files', early.id)).not.toBeNull();
  });

  it('restores an item whose folder is still in the trash with its parent folders only', async () => {
    const top = await folder(booted, ana, 'Top');
    const inner = await folder(booted, ana, 'Inner', top.id);
    const wanted = await file(booted, ana, { name: 'wanted.txt', parent: inner.id });

    await file(booted, ana, { name: 'other.txt', parent: top.id });
    await post(ana, 'purge', { items: [item('folder', top)], mode: 'trash' });

    const restored = await post<{ count: number }>(ana, 'restore', {
      items: [item('file', wanted)],
    });

    expect(restored.body.count).toBe(3);
    expect(await names(ana)).toEqual(['folder:Top']);
    expect(await names(ana, `?folder=${top.id}`)).toEqual(['folder:Inner']);
    expect(await names(ana, `?folder=${inner.id}`)).toEqual(['file:wanted.txt']);
    expect(await names(ana, '?view=trash')).toEqual(['file:other.txt']);
  });

  it("refuses to trash or restore what the person can't edit", async () => {
    const plans = await folder(booted, ana, 'Plans');

    await share(booted, ana, item('folder', plans), { viewers: [sam.id] });

    expect(
      (await post(sam, 'purge', { items: [item('folder', plans)], mode: 'trash' })).status,
    ).toBe(403);

    await post(ana, 'purge', { items: [item('folder', plans)], mode: 'trash' });

    expect((await post(sam, 'restore', { items: [item('folder', plans)] })).status).toBe(403);
    expect(await deletedAt('folders', plans.id)).not.toBeNull();
  });

  it('deletes items trashed over 30 days ago in the drive-purge job, and their marks', async () => {
    const old = await file(booted, ana, { name: 'old.txt' });
    const fresh = await file(booted, ana, { name: 'fresh.txt' });

    await post(ana, 'mark', { item: item('file', old), starred: true });
    await post(ana, 'purge', { items: [item('file', old), item('file', fresh)], mode: 'trash' });

    await booted.frogbot.db.updateOne({
      collection: 'files',
      id: old.id,
      data: { deletedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString() },
      returning: false,
    });

    await booted.frogbot.jobs.queue({
      task: 'drive-purge',
      input: {},
      queue: FROGBOT_QUEUE,
      overrideAccess: true,
    });

    await runJobs(booted);

    const { docs } = await booted.frogbot.find({
      collection: 'files',
      trash: true,
      depth: 0,
      overrideAccess: true,
    });

    expect(docs.map(({ filename }) => filename)).toEqual(['fresh.txt']);
    expect(
      (await booted.frogbot.count({ collection: 'drive-marks', overrideAccess: true })).totalDocs,
    ).toBe(0);
  });

  it('renames a file without storing it again, and a folder', async () => {
    const plans = await folder(booted, ana, 'Plans');
    const notes = await file(booted, ana, { name: 'notes.txt', text: 'kept bytes' });
    const versions = async () =>
      (
        await booted.frogbot.countVersions({
          collection: 'files',
          where: { parent: { equals: notes.id } },
          overrideAccess: true,
        })
      ).totalDocs;

    const before = await versions();

    expect(
      (await post(ana, 'rename', { item: item('file', notes), name: 'final.txt' })).status,
    ).toBe(200);
    expect(
      (await post(ana, 'rename', { item: item('folder', plans), name: 'Roadmap' })).status,
    ).toBe(200);
    expect(await names(ana)).toEqual(['folder:Roadmap', 'file:final.txt']);
    expect(await names(ana, '?q=final')).toEqual(['file:final.txt']);

    const stored = await booted.frogbot.findByID({
      collection: 'files',
      id: notes.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(stored.filename).toBe(notes.filename);
    expect(await versions()).toBe(before + 1);

    const read = await fetch(new URL(String(stored.url), booted.baseUrl), { headers: ana.headers });

    expect(await read.text()).toBe('kept bytes');
    expect((await post(sam, 'rename', { item: item('file', notes), name: 'x.txt' })).status).toBe(
      404,
    );
    expect((await post(ana, 'rename', { item: item('file', notes), name: 'a/b.txt' })).status).toBe(
      400,
    );
  });

  for (const order of ['file first', 'folder first'] as const) {
    it(`deletes for good a trashed folder and a file trashed earlier inside it (${order})`, async () => {
      const box = await folder(booted, ana, 'Box');
      const early = await file(booted, ana, { name: 'early.txt', parent: box.id });

      await post(ana, 'purge', { items: [item('file', early)], mode: 'trash' });
      await post(ana, 'purge', { items: [item('folder', box)], mode: 'trash' });

      expect(await names(ana, '?view=trash')).toEqual(['folder:Box', 'file:early.txt']);

      const items =
        order === 'file first'
          ? [item('file', early), item('folder', box)]
          : [item('folder', box), item('file', early)];

      const deleted = await post<{ count: number }>(ana, 'purge', { items, mode: 'delete' });

      expect([deleted.status, deleted.body.count]).toEqual([200, 2]);
      expect(await names(ana, '?view=trash')).toEqual([]);
    });
  }

  it('restores a folder with its contents after it was trashed twice', async () => {
    const box = await folder(booted, ana, 'Box');
    const inside = await file(booted, ana, { name: 'inside.txt', parent: box.id });

    await post(ana, 'purge', { items: [item('folder', box)], mode: 'trash' });

    const first = await deletedAt('folders', box.id);

    await post(ana, 'purge', { items: [item('folder', box)], mode: 'trash' });

    expect(await deletedAt('folders', box.id)).toEqual(first);
    expect((await post(ana, 'restore', { items: [item('folder', box)] })).status).toBe(200);
    expect(await deletedAt('files', inside.id)).toBeNull();
  });

  it('lists a trashed folder with many child folders on the first Trash page', async () => {
    const top = await folder(booted, ana, 'zz Top');

    for (let i = 0; i < 60; i += 1) {
      await folder(booted, ana, `a${String(i).padStart(2, '0')}`, top.id);
    }

    await post(ana, 'purge', { items: [item('folder', top)], mode: 'trash' });

    const page = await browse(ana, '?view=trash');

    expect(page.body.items.map(({ name }) => name)).toEqual(['zz Top']);
    expect(page.body.nextCursor).toBeNull();
  });

  it("keeps a file someone else trashed out of a viewer's Trash", async () => {
    const memo = await file(booted, ana, { name: 'memo.txt' });

    await share(booted, ana, item('file', memo), { viewers: [sam.id] });
    await post(ana, 'purge', { items: [item('file', memo)], mode: 'trash' });

    expect(await names(sam, '?view=trash')).toEqual([]);
    expect(await names(ana, '?view=trash')).toEqual(['file:memo.txt']);
  });

  it("answers drive.not-found when renaming a file or folder the person can't read", async () => {
    const memo = await file(booted, ana, { name: 'memo.txt' });
    const res = await post(sam, 'rename', { item: item('file', memo), name: 'x.txt' });

    expect([res.status, res.body.code]).toEqual([404, 'drive.not-found']);

    const plans = await folder(booted, ana, 'Plans');
    const renamed = await post(sam, 'rename', { item: item('folder', plans), name: 'X' });

    expect([renamed.status, renamed.body.code]).toEqual([404, 'drive.not-found']);
  });

  it('deletes for good only what is already in the trash, and only for its owner', async () => {
    const box = await folder(booted, ana, 'Shared box');
    const inside = await file(booted, ana, { name: 'live.txt', parent: box.id });

    await share(booted, ana, { kind: 'folder', id: box.id }, { everyone: 'edit' });

    const live = await post(sam, 'purge', { items: [item('folder', box)], mode: 'delete' });

    expect([live.status, live.body.code]).toEqual([400, 'drive.invalid']);
    expect(await deletedAt('files', inside.id)).toBeNull();

    await post(ana, 'purge', { items: [item('folder', box)], mode: 'trash' });

    const editor = await post(sam, 'purge', { items: [item('folder', box)], mode: 'delete' });

    expect([editor.status, editor.body.code]).toEqual([403, 'drive.forbidden']);

    const deleted = await post<{ count: number }>(ana, 'purge', {
      items: [item('folder', box)],
      mode: 'delete',
    });

    expect([deleted.status, deleted.body.count]).toEqual([200, 2]);
  });

  it('keeps one mark per person and item, and fills Recent with what they can still open', async () => {
    const mine = await file(booted, sam, { name: 'mine.txt' });

    await Promise.all([
      post(sam, 'mark', { item: item('file', mine), opened: true }),
      post(sam, 'mark', { item: item('file', mine), opened: true }),
      post(sam, 'mark', { item: item('file', mine), starred: true }),
    ]);

    expect(
      (await booted.frogbot.count({ collection: 'drive-marks', overrideAccess: true })).totalDocs,
    ).toBe(1);

    const box = await folder(booted, ana, 'Box');

    await share(booted, ana, { kind: 'folder', id: box.id }, { viewers: [sam.id] });

    for (let index = 0; index < 50; index += 1) {
      const theirs = await file(booted, ana, { name: `t${index}.txt`, parent: box.id });

      await post(sam, 'mark', { item: item('file', theirs), opened: true });
    }

    await share(booted, ana, { kind: 'folder', id: box.id }, {});

    expect(await names(sam, '?view=recent')).toEqual(['file:mine.txt']);
  });

  it('filters Recent, Starred and Trash by the search box', async () => {
    const plan = await file(booted, ana, { name: 'plan.txt' });
    const notes = await file(booted, ana, { name: 'notes.txt' });

    for (const doc of [plan, notes]) {
      await post(ana, 'mark', { item: item('file', doc), opened: true, starred: true });
    }

    expect(await names(ana, '?view=recent&q=plan')).toEqual(['file:plan.txt']);
    expect(await names(ana, '?view=starred&q=plan')).toEqual(['file:plan.txt']);

    await post(ana, 'purge', { items: [item('file', plan), item('file', notes)], mode: 'trash' });

    expect(await names(ana, '?view=trash&q=notes')).toEqual(['file:notes.txt']);
  });

  it('purges an expired folder with folders inside it', async () => {
    const box = await folder(booted, ana, 'Box');
    const inner = await folder(booted, ana, 'Inner', box.id);

    await file(booted, ana, { name: 'deep.txt', parent: inner.id });
    await runJobs(booted);
    await post(ana, 'purge', { items: [item('folder', box)], mode: 'trash' });

    const expired = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();

    for (const id of [box.id, inner.id]) {
      await booted.frogbot.db.updateOne({
        collection: 'folders',
        id,
        data: { deletedAt: expired },
        returning: false,
      });
    }

    await booted.frogbot.db.updateMany({
      collection: 'files',
      where: { id: { exists: true } },
      data: { deletedAt: expired },
      returning: false,
    });

    await booted.frogbot.jobs.queue({
      task: 'drive-purge',
      input: {},
      queue: FROGBOT_QUEUE,
      overrideAccess: true,
    });

    await runJobs(booted);

    expect(
      (await booted.frogbot.count({ collection: 'folders', trash: true, overrideAccess: true }))
        .totalDocs,
    ).toBe(0);
  });

  it('lists only files for kind=file, so folders never crowd out @ matches', async () => {
    await folder(booted, ana, 'plan folder');
    await file(booted, ana, { name: 'plan.txt' });

    expect(await names(ana, '?q=plan&kind=file')).toEqual(['file:plan.txt']);
    expect((await browse(ana, '?kind=page')).status).toBe(400);
  });
});
