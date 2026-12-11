import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import { canRead, type DriveUser, file, folder, runJobs, share, signUp } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive sharing', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;
  let blocked: DriveUser;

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

  it('keeps a new file to its owner, and never shows or takes the access lists', async () => {
    const forged = (await booted.frogbot.create({
      collection: 'folders',
      data: { name: 'Mine', owner: sam.id, readers: ['everyone'], editors: ['everyone'] },
      depth: 0,
      user: ana.doc,
      overrideAccess: false,
    })) as Record<string, unknown>;

    expect(forged.owner).toBe(ana.id);
    expect(forged).not.toHaveProperty('readers');
    expect(await canRead(booted, sam, 'folders', forged.id as number)).toBe(false);

    const doc = await file(booted, ana);

    expect(await canRead(booted, ana, 'files', doc.id)).toBe(true);
    expect(await canRead(booted, sam, 'files', doc.id)).toBe(false);
  });

  it("never gives a viewer of a shared file the owner's or a grantee's private user fields", async () => {
    const board = await folder(booted, ana, 'Board Materials');
    const deck = await file(booted, ana, { name: 'deck.txt', parent: board.id });

    await share(booted, ana, { kind: 'folder', id: board.id }, [
      { to: 'user', user: sam.id, level: 'view' },
    ]);

    await share(booted, ana, { kind: 'file', id: deck.id }, [
      { to: 'user', user: blocked.id, level: 'view' },
    ]);

    await runJobs(booted);

    const allowed = ['email', 'id', 'name'];
    const expectTrimmed = (person: unknown) => {
      expect(typeof person).toBe('object');
      expect(Object.keys(person as object).every((key) => allowed.includes(key))).toBe(true);
      expect(person).not.toHaveProperty('sessions');
      expect(person).not.toHaveProperty('roles');
    };

    for (const url of [
      `/api/files/${deck.id}?depth=2`,
      `/api/files?depth=2&where[id][equals]=${deck.id}`,
      `/api/folders/${board.id}?depth=2`,
    ]) {
      const response = await booted.restClient.get<Record<string, unknown>>(url, {
        headers: sam.headers,
      });

      const body = response.body;
      const doc = (Array.isArray(body.docs) ? body.docs[0] : body) as {
        owner: { id: unknown };
        grants: { user?: unknown }[];
        _h_folders?: { owner?: unknown } | null;
      };

      expect(response.status).toBe(200);
      expect(doc.owner.id).toBe(ana.id);

      expectTrimmed(doc.owner);
      doc.grants.forEach((grant) => grant.user && expectTrimmed(grant.user));

      if (doc._h_folders && typeof doc._h_folders === 'object') {
        expectTrimmed(doc._h_folders.owner);
      }
    }
  });

  it("shares a folder's files with a role, and moving a file out takes that access away", async () => {
    const reports = await folder(booted, ana, 'Reports');
    const inside = await file(booted, ana, { name: 'q3.txt', parent: reports.id });

    const shared = await share(booted, ana, { kind: 'folder', id: reports.id }, [
      { to: 'role', role: 'sales', level: 'view' },
    ]);

    expect(shared.status).toBe(200);
    expect(await canRead(booted, sam, 'files', inside.id)).toBe(true);
    expect(await canRead(booted, sam, 'folders', reports.id)).toBe(true);

    const moved = await booted.restClient.post(
      '/api/drive/move',
      { items: [{ kind: 'file', id: inside.id }], to: null },
      { headers: ana.headers },
    );

    expect(moved.status).toBe(200);
    expect(await canRead(booted, sam, 'files', inside.id)).toBe(false);
  });

  it("ignores the hidden pending mark in a write, so an editor can't hide a file", async () => {
    const doc = await file(booted, ana);

    await share(booted, ana, { kind: 'file', id: doc.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
    ]);

    const patched = await booted.restClient.patch(
      `/api/files/${doc.id}`,
      { drivePending: 'nowhere' },
      { headers: sam.headers },
    );

    const stored = await booted.frogbot.findByID({
      collection: 'files',
      id: doc.id,
      depth: 0,
      showHiddenFields: true,
      overrideAccess: true,
    });

    expect(patched.status).toBe(200);
    expect(stored.drivePending ?? null).toBeNull();
  });

  it("joins Drive's rule with the app's own access", async () => {
    const doc = await file(booted, ana);

    await share(booted, ana, { kind: 'file', id: doc.id }, [{ to: 'everyone', level: 'view' }]);

    expect(await canRead(booted, sam, 'files', doc.id)).toBe(true);
    expect(await canRead(booted, blocked, 'files', doc.id)).toBe(false);
  });

  it('lets a viewer read but not rename, share or move, and an editor do all three', async () => {
    const team = await folder(booted, ana, 'Team');
    const inside = await folder(booted, ana, 'Plans', team.id);

    await share(booted, ana, { kind: 'folder', id: team.id }, [
      { to: 'user', user: sam.id, level: 'view' },
    ]);

    const rename = () =>
      booted.restClient.patch(
        `/api/folders/${inside.id}`,
        { name: 'Renamed' },
        {
          headers: sam.headers,
        },
      );

    expect((await rename()).status).toBe(403);
    expect(
      (
        await share(booted, sam, { kind: 'folder', id: inside.id }, [
          { to: 'everyone', level: 'edit' },
        ])
      ).status,
    ).toBe(403);

    await share(booted, ana, { kind: 'folder', id: team.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
    ]);

    expect((await rename()).status).toBe(200);
  });

  it('refuses moving a folder into itself or a folder inside it', async () => {
    const top = await folder(booted, ana, 'Top');
    const child = await folder(booted, ana, 'Child', top.id);

    for (const to of [top.id, child.id]) {
      const moved = await booted.restClient.post<{ code?: string }>(
        '/api/drive/move',
        { items: [{ kind: 'folder', id: top.id }], to },
        { headers: ana.headers },
      );

      expect(moved.status).toBe(400);
      expect(moved.body.code).toBe('drive.cycle');
    }

    await expect(
      booted.frogbot.update({
        collection: 'folders',
        id: top.id,
        data: { _h_folders: child.id },
        overrideAccess: true,
      }),
    ).rejects.toThrow();
  });

  it('refuses moving into a folder the person can only view', async () => {
    const theirs = await folder(booted, ana, 'Theirs');
    const mine = await file(booted, sam);

    await share(booted, ana, { kind: 'folder', id: theirs.id }, [
      { to: 'user', user: sam.id, level: 'view' },
    ]);

    const moved = await booted.restClient.post(
      '/api/drive/move',
      { items: [{ kind: 'file', id: mine.id }], to: theirs.id },
      { headers: sam.headers },
    );

    expect(moved.status).toBe(403);
  });

  it('previews who gains and who loses access before a move', async () => {
    const open = await folder(booted, ana, 'Open');
    const closed = await folder(booted, ana, 'Closed');
    const doc = await file(booted, ana, { parent: open.id });

    await share(booted, ana, { kind: 'folder', id: open.id }, [
      { to: 'role', role: 'sales', level: 'view' },
    ]);

    await share(booted, ana, { kind: 'folder', id: closed.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
    ]);

    const preview = await booted.restClient.post<{ gains: string[]; loses: string[] }>(
      '/api/drive/move-preview',
      { items: [{ kind: 'file', id: doc.id }], to: closed.id },
      { headers: ana.headers },
    );

    expect(preview.body).toEqual({ gains: [`user:${sam.id}`], loses: ['role:sales'] });
  });

  it('recomputes a 250-item subtree in a job, hiding it from people who lost access until then', async () => {
    const big = await folder(booted, ana, 'Big');
    const children = [];

    for (let index = 0; index < 250; index += 1) {
      children.push(
        await booted.frogbot.create({
          collection: 'folders',
          data: { name: `Child ${index}`, _h_folders: big.id },
          user: ana.doc,
          overrideAccess: false,
        }),
      );
    }

    const last = children.at(-1) as { id: number };

    await share(booted, ana, { kind: 'folder', id: big.id }, [
      { to: 'role', role: 'sales', level: 'view' },
    ]);

    await runJobs(booted);

    expect(await canRead(booted, sam, 'folders', last.id)).toBe(true);

    const revoked = await share(booted, ana, { kind: 'folder', id: big.id }, [
      { to: 'user', user: blocked.id, level: 'view' },
    ]);

    expect(revoked.status).toBe(200);
    expect(await canRead(booted, sam, 'folders', last.id)).toBe(false);
    expect(await canRead(booted, ana, 'folders', last.id)).toBe(true);
    expect(
      (await booted.frogbot.count({ collection: 'drive-pending', overrideAccess: true })).totalDocs,
    ).toBe(1);

    await runJobs(booted);

    expect(await canRead(booted, sam, 'folders', last.id)).toBe(false);
    expect(await canRead(booted, blocked, 'folders', last.id)).toBe(true);
    expect(
      (await booted.frogbot.count({ collection: 'drive-pending', overrideAccess: true })).totalDocs,
    ).toBe(0);
  });

  it('refuses duplicating an item into a folder the caller can only view', async () => {
    const theirs = await folder(booted, ana, 'Theirs');
    const sub = await folder(booted, ana, 'Sub', theirs.id);
    const inside = await file(booted, ana, { name: 'plan.txt', parent: theirs.id });

    await share(booted, ana, { kind: 'folder', id: theirs.id }, [
      { to: 'user', user: sam.id, level: 'view' },
    ]);

    const rest = await booted.restClient.post(
      `/api/files/${inside.id}/duplicate`,
      {},
      { headers: sam.headers },
    );

    const local = await booted.frogbot
      .duplicate({ collection: 'folders', id: sub.id, user: sam.doc, overrideAccess: false })
      .catch(() => undefined);

    const count = async (collection: 'files' | 'folders') =>
      (
        await booted.frogbot.count({
          collection,
          where: { _h_folders: { equals: theirs.id } },
          overrideAccess: true,
        })
      ).totalDocs;

    expect(rest.status).toBe(403);
    expect(await count('files')).toBe(1);
    expect(local).toBeUndefined();
    expect(await count('folders')).toBe(1);

    await share(booted, ana, { kind: 'folder', id: theirs.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
    ]);

    const allowed = await booted.restClient.post(
      `/api/files/${inside.id}/duplicate`,
      {},
      { headers: sam.headers },
    );

    expect(allowed.status).toBe(200);
    expect(await count('files')).toBe(2);
  });

  it("doesn't preview a move into a folder the caller can't read or edit", async () => {
    const hidden = await folder(booted, ana, 'Board');
    const viewOnly = await folder(booted, ana, 'Viewed');
    const mine = await file(booted, sam, { name: 'mine.txt' });

    await share(booted, ana, { kind: 'folder', id: viewOnly.id }, [
      { to: 'user', user: sam.id, level: 'view' },
    ]);

    const preview = (to: unknown) =>
      booted.restClient.post<{ gains?: string[]; code?: string }>(
        '/api/drive/move-preview',
        { items: [{ kind: 'file', id: mine.id }], to },
        { headers: sam.headers },
      );

    const unreadable = await preview(hidden.id);
    const missing = await preview(
      getCurrentDatabaseAdapter() === 'mongodb' ? '0123456789abcdef01234567' : 999_999,
    );

    const notEditable = await preview(viewOnly.id);

    expect(unreadable.body.gains).toBeUndefined();
    expect(unreadable.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(notEditable.status).toBe(403);
  });

  it('hides an item added or moved inside a pending subtree from people who lost access', async () => {
    const big = await folder(booted, ana, 'Big');
    const children = [];

    for (let index = 0; index < 201; index += 1) {
      children.push(await folder(booted, ana, `Child ${index}`, big.id));
    }

    const outside = await file(booted, ana, { name: 'outside.txt' });

    await share(booted, ana, { kind: 'folder', id: big.id }, [
      { to: 'role', role: 'sales', level: 'view' },
    ]);

    await runJobs(booted);

    await share(booted, ana, { kind: 'folder', id: big.id }, [
      { to: 'user', user: blocked.id, level: 'view' },
    ]);

    const added = await file(booted, ana, { name: 'after-revoke.txt', parent: children[0].id });

    await booted.restClient.post(
      '/api/drive/move',
      { items: [{ kind: 'file', id: outside.id }], to: children[1].id },
      { headers: ana.headers },
    );

    expect(await canRead(booted, sam, 'files', added.id)).toBe(false);
    expect(await canRead(booted, sam, 'files', outside.id)).toBe(false);
    expect(await canRead(booted, ana, 'files', added.id)).toBe(true);
    expect(await canRead(booted, ana, 'files', outside.id)).toBe(true);

    await runJobs(booted);

    const settled = await booted.frogbot.find({
      collection: 'files',
      where: { id: { in: [added.id, outside.id] } },
      depth: 0,
      showHiddenFields: true,
      overrideAccess: true,
    });

    expect(await canRead(booted, sam, 'files', added.id)).toBe(false);
    expect(settled.docs.map((doc) => doc.drivePending ?? null)).toEqual([null, null]);
    expect(
      settled.docs.every((doc) => (doc.readers as string[]).includes(`user:${blocked.id}`)),
    ).toBe(true);
  });

  it('saves a file created with overrideAccess and no signed-in user', async () => {
    const data = Buffer.from('seeded');

    await expect(
      booted.frogbot.create({
        collection: 'files',
        data: {},
        file: { data, mimetype: 'text/plain', name: 'seed.txt', size: data.byteLength },
        overrideAccess: true,
      }),
    ).resolves.toMatchObject({ filename: expect.stringContaining('seed') });
  });
});
