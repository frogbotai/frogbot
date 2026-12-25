import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DriveMovePreview } from '@frogbotai/plugin-drive';
import type { DocID } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import { canRead, type Doc, type DriveUser, file, folder, share, signUp } from './shared.js';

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
    sam = await signUp(booted, 'sam');
    blocked = await signUp(booted, 'blocked');
  });

  it('keeps a new file to its owner, whatever owner a write names', async () => {
    const forged = (await booted.frogbot.create({
      collection: 'folders',
      data: { name: 'Mine', owner: sam.id },
      depth: 0,
      user: ana.doc,
      overrideAccess: false,
    })) as Record<string, unknown>;

    expect(forged.owner).toBe(ana.id);
    expect(forged).not.toHaveProperty('readers');
    expect(forged).not.toHaveProperty('grants');
    expect(await canRead(booted, sam, 'folders', forged.id as number)).toBe(false);

    const doc = await file(booted, ana);

    expect(await canRead(booted, ana, 'files', doc.id)).toBe(true);
    expect(await canRead(booted, sam, 'files', doc.id)).toBe(false);
  });

  it("never gives a viewer of a shared file the owner's or a grantee's private user fields", async () => {
    const board = await folder(booted, ana, 'Board Materials');
    const deck = await file(booted, ana, { name: 'deck.txt', parent: board.id });

    await share(booted, ana, { kind: 'folder', id: board.id }, { viewers: [sam.id] });
    await share(booted, ana, { kind: 'file', id: deck.id }, { editors: [sam.id, blocked.id] });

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
        viewers: unknown[];
        editors: unknown[];
        _h_folders?: { owner?: unknown } | null;
      };

      expect(response.status).toBe(200);
      expect(doc.owner.id).toBe(ana.id);

      expectTrimmed(doc.owner);
      [...doc.viewers, ...doc.editors].forEach(expectTrimmed);

      if (doc._h_folders && typeof doc._h_folders === 'object') {
        expectTrimmed(doc._h_folders.owner);
      }
    }
  });

  it('shares everything inside a folder however deep, and moving a file out takes that access away', async () => {
    const reports = await folder(booted, ana, 'Reports');
    const q3 = await folder(booted, ana, 'Q3', reports.id);
    const raw = await folder(booted, ana, 'Raw', q3.id);
    const inside = await file(booted, ana, { name: 'q3.txt', parent: raw.id });

    expect(await canRead(booted, sam, 'files', inside.id)).toBe(false);

    const shared = await share(
      booted,
      ana,
      { kind: 'folder', id: reports.id },
      {
        viewers: [sam.id],
      },
    );

    expect(shared.status).toBe(200);
    expect(shared.body).toMatchObject({ viewers: [sam.id], editors: [], everyone: null });
    expect(await canRead(booted, sam, 'files', inside.id)).toBe(true);
    expect(await canRead(booted, sam, 'folders', raw.id)).toBe(true);
    expect(await canRead(booted, sam, 'folders', reports.id)).toBe(true);

    const moved = await booted.restClient.post(
      '/api/drive/move',
      { items: [{ kind: 'file', id: inside.id }], to: null },
      { headers: ana.headers },
    );

    expect(moved.status).toBe(200);
    expect(await canRead(booted, sam, 'files', inside.id)).toBe(false);
  });

  it('stops inheriting a share in the same request once a folder moves out of the shared folder', async () => {
    const shared = await folder(booted, ana, 'Shared');
    const inner = await folder(booted, ana, 'Inner', shared.id);
    const doc = await file(booted, ana, { name: 'inner.txt', parent: inner.id });

    await share(booted, ana, { kind: 'folder', id: shared.id }, { editors: [sam.id] });

    const req = await booted.frogbot.createRequest({ user: sam.doc });
    const countAs = async () =>
      (
        await booted.frogbot.count({
          collection: 'files',
          where: { id: { equals: doc.id } },
          overrideAccess: false,
          req,
        })
      ).totalDocs;

    expect(await countAs()).toBe(1);

    await booted.frogbot.update({
      collection: 'folders',
      id: inner.id,
      data: { _h_folders: null },
      depth: 0,
      overrideAccess: false,
      req,
    });

    expect(await canRead(booted, sam, 'files', doc.id)).toBe(false);
    expect(await countAs()).toBe(0);
    await expect(
      booted.frogbot.update({
        collection: 'files',
        id: doc.id,
        data: { name: 'still editing' },
        depth: 0,
        overrideAccess: false,
        req,
      }),
    ).rejects.toThrow();
  });

  it('lets a view-only folder never grant edit below it, and an editor share lower down still does', async () => {
    const team = await folder(booted, ana, 'Team');
    const plans = await folder(booted, ana, 'Plans', team.id);
    const drafts = await folder(booted, ana, 'Drafts', plans.id);
    const doc = await file(booted, ana, { parent: drafts.id });

    await share(booted, ana, { kind: 'folder', id: team.id }, { viewers: [sam.id] });

    const rename = (id: DocID) =>
      booted.restClient.patch(`/api/files/${id}`, { name: 'Taken' }, { headers: sam.headers });

    expect(await canRead(booted, sam, 'files', doc.id)).toBe(true);
    expect((await rename(doc.id)).status).toBe(403);

    await share(booted, ana, { kind: 'folder', id: plans.id }, { editors: [sam.id] });

    expect((await rename(doc.id)).status).toBe(200);
    expect((await file(booted, sam, { name: 'in.txt', parent: drafts.id })).owner).toMatchObject({
      id: sam.id,
    });

    await share(booted, ana, { kind: 'folder', id: plans.id }, {});
    await share(booted, ana, { kind: 'folder', id: team.id }, { everyone: 'edit' });

    expect((await rename(doc.id)).status).toBe(200);
    expect(await canRead(booted, blocked, 'files', doc.id)).toBe(false);
  });

  it('refuses a plain update of the sharing fields when canShare refuses, and reads them back as ids', async () => {
    const noshare = await signUp(booted, 'noshare');
    const doc = await file(booted, ana);

    await share(booted, ana, { kind: 'file', id: doc.id }, { editors: [noshare.id] });

    const patched = await booted.restClient.patch(
      `/api/files/${doc.id}`,
      { everyone: 'edit', viewers: [sam.id] },
      { headers: noshare.headers },
    );

    const refused = await share(
      booted,
      noshare,
      { kind: 'file', id: doc.id },
      {
        everyone: 'edit',
      },
    );

    const stored = await booted.frogbot.findByID({
      collection: 'files',
      id: doc.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(patched.status).toBe(200);
    expect(refused.status).toBe(403);
    expect(stored.everyone ?? null).toBeNull();
    expect(stored.viewers).toEqual([]);
    expect(stored.editors).toEqual([noshare.id]);
    expect(await canRead(booted, sam, 'files', doc.id)).toBe(false);
  });

  it("joins Drive's rule with the app's own access", async () => {
    const doc = await file(booted, ana);

    await share(booted, ana, { kind: 'file', id: doc.id }, { everyone: 'view' });

    expect(await canRead(booted, sam, 'files', doc.id)).toBe(true);
    expect(await canRead(booted, blocked, 'files', doc.id)).toBe(false);
  });

  it('lets a viewer read but not rename, share or move, and an editor do all three', async () => {
    const team = await folder(booted, ana, 'Team');
    const inside = await folder(booted, ana, 'Plans', team.id);

    await share(booted, ana, { kind: 'folder', id: team.id }, { viewers: [sam.id] });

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
      (await share(booted, sam, { kind: 'folder', id: inside.id }, { everyone: 'edit' })).status,
    ).toBe(403);

    await share(booted, ana, { kind: 'folder', id: team.id }, { editors: [sam.id] });

    expect((await rename()).status).toBe(200);
  });

  it('lets an editor of a file save it in a folder they cannot edit, but not move it to another', async () => {
    const team = await folder(booted, ana, 'Team');
    const other = await folder(booted, ana, 'Other');
    const doc = await file(booted, ana, { parent: team.id });

    await share(booted, ana, { kind: 'file', id: doc.id }, { editors: [sam.id] });

    const save = (data: Record<string, unknown>) =>
      booted.restClient.patch(`/api/files/${doc.id}`, data, { headers: sam.headers });

    expect((await save({ name: 'Renamed', _h_folders: team.id })).status).toBe(200);
    expect((await save({ _h_folders: other.id })).status).toBe(403);

    const access = await booted.restClient.post<{ update?: unknown }>(
      `/api/files/access/${doc.id}`,
      {},
      { headers: sam.headers },
    );

    expect(access.body.update).toBeTruthy();
  });

  it('lets an editor of a file in a folder they cannot edit save it through a bulk update that keeps the folder', async () => {
    const team = await folder(booted, ana, 'Team');
    const other = await folder(booted, ana, 'Other');
    const doc = await file(booted, ana, { name: 'plan.txt', parent: team.id });

    await share(booted, ana, { kind: 'file', id: doc.id }, { editors: [sam.id] });

    const bulk = (data: Record<string, unknown>) =>
      booted.restClient.patch(`/api/files?where[id][equals]=${doc.id}`, data, {
        headers: sam.headers,
      });

    const stored = () =>
      booted.frogbot.findByID({ collection: 'files', id: doc.id, depth: 0, overrideAccess: true });

    expect((await bulk({ name: 'Bulk', _h_folders: team.id })).status).toBe(200);
    expect((await stored()).name).toBe('Bulk');

    await bulk({ _h_folders: other.id });

    expect(String((await stored())._h_folders)).toBe(String(team.id));
  });

  it('answers a move of a folder into itself the same whether or not the folder exists', async () => {
    const hidden = await folder(booted, sam, 'Hidden');

    for (const id of [hidden.id, 99999]) {
      const moved = await booted.restClient.post<{ code?: string }>(
        '/api/drive/move',
        { items: [{ kind: 'folder', id }], to: id },
        { headers: ana.headers },
      );

      expect(moved.status).toBe(400);
      expect(moved.body.code).toBe('drive.cycle');
    }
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

  it('refuses moving a folder under a live folder whose trashed parent sits inside it', async () => {
    const top = await folder(booted, ana, 'Top');
    const trashed = await folder(booted, ana, 'Trashed', top.id);
    const live = await folder(booted, ana, 'Live', trashed.id);

    await booted.frogbot.update({
      collection: 'folders',
      id: trashed.id,
      data: { deletedAt: new Date().toISOString() },
      overrideAccess: true,
    });

    const moved = await booted.restClient.post<{ code?: string }>(
      '/api/drive/move',
      { items: [{ kind: 'folder', id: top.id }], to: live.id },
      { headers: ana.headers },
    );

    expect(moved.status).toBe(400);
    expect(moved.body.code).toBe('drive.cycle');

    await expect(
      booted.frogbot.update({
        collection: 'folders',
        id: top.id,
        data: { _h_folders: live.id },
        overrideAccess: true,
      }),
    ).rejects.toMatchObject({
      data: { errors: [{ path: '_h_folders', message: "A folder can't move into itself." }] },
    });
  });

  it('refuses moving into a folder the person can only view', async () => {
    const theirs = await folder(booted, ana, 'Theirs');
    const mine = await file(booted, sam);

    await share(booted, ana, { kind: 'folder', id: theirs.id }, { viewers: [sam.id] });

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
    const inner = await folder(booted, ana, 'Inner', closed.id);
    const doc = await file(booted, ana, { parent: open.id });

    await share(
      booted,
      ana,
      { kind: 'folder', id: open.id },
      {
        viewers: [blocked.id],
        everyone: 'view',
      },
    );

    await share(booted, ana, { kind: 'folder', id: closed.id }, { editors: [sam.id] });

    const preview = await booted.restClient.post<DriveMovePreview>(
      '/api/drive/move-preview',
      { items: [{ kind: 'file', id: doc.id }], to: inner.id },
      { headers: ana.headers },
    );

    expect(preview.body).toEqual({
      gains: [sam.id],
      loses: [blocked.id],
      everyone: { before: 'view', after: null },
    });
  });

  it('shares over 500 folders inside a shared folder, and takes them back with one write', async () => {
    const big = await folder(booted, ana, 'Big');
    let last: Doc = big;

    for (let index = 0; index < 510; index += 1) {
      last = await booted.frogbot.create({
        collection: 'folders',
        data: { name: `Child ${index}`, _h_folders: index < 505 ? big.id : last.id },
        user: ana.doc,
        overrideAccess: true,
      });
    }

    const deep = await file(booted, ana, { name: 'deep.txt', parent: last.id });

    await share(booted, ana, { kind: 'folder', id: big.id }, { viewers: [sam.id] });

    expect(await canRead(booted, sam, 'folders', last.id)).toBe(true);
    expect(await canRead(booted, sam, 'files', deep.id)).toBe(true);

    const listed = await booted.frogbot.count({
      collection: 'folders',
      user: sam.doc,
      overrideAccess: false,
    });

    expect(listed.totalDocs).toBe(511);

    await share(booted, ana, { kind: 'folder', id: big.id }, { viewers: [blocked.id] });

    expect(await canRead(booted, sam, 'files', deep.id)).toBe(false);
    expect(await canRead(booted, ana, 'files', deep.id)).toBe(true);
  });

  it('refuses duplicating an item into a folder the caller can only view', async () => {
    const theirs = await folder(booted, ana, 'Theirs');
    const sub = await folder(booted, ana, 'Sub', theirs.id);
    const inside = await file(booted, ana, { name: 'plan.txt', parent: theirs.id });

    await share(booted, ana, { kind: 'folder', id: theirs.id }, { viewers: [sam.id] });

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

    await share(booted, ana, { kind: 'folder', id: theirs.id }, { editors: [sam.id] });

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

    await share(booted, ana, { kind: 'folder', id: viewOnly.id }, { viewers: [sam.id] });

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

  it("keeps everyone else's access when a person is deleted", async () => {
    const box = await folder(booted, ana, 'Box');
    const doc = await file(booted, ana, { parent: box.id });

    await share(
      booted,
      ana,
      { kind: 'folder', id: box.id },
      {
        viewers: [sam.id],
        editors: [blocked.id],
      },
    );

    await booted.frogbot.delete({ collection: 'users', id: sam.id, overrideAccess: true });

    const stored = await booted.frogbot.findByID({
      collection: 'folders',
      id: box.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(stored.viewers).toEqual(getCurrentDatabaseAdapter() === 'mongodb' ? [sam.id] : []);
    expect(stored.editors).toEqual([blocked.id]);
    expect(await canRead(booted, ana, 'files', doc.id)).toBe(true);
    expect(
      (
        await booted.restClient.patch(
          `/api/files/${doc.id}`,
          { name: 'Still mine to edit' },
          { headers: blocked.headers },
        )
      ).status,
    ).toBe(200);
  });

  it('drops a person who no longer exists from a share instead of failing it', async () => {
    const box = await folder(booted, ana, 'Box');
    const gone = getCurrentDatabaseAdapter() === 'mongodb' ? '0123456789abcdef01234567' : 999_999;
    const shared = await share(
      booted,
      ana,
      { kind: 'folder', id: box.id },
      {
        viewers: [sam.id, gone],
      },
    );

    expect(shared.status).toBe(200);
    expect(shared.body.viewers).toEqual([sam.id]);
  });

  it('refuses a share change to an item in the trash, by the endpoint or a plain update', async () => {
    const box = await folder(booted, ana, 'Box');
    const doc = await file(booted, ana, { parent: box.id });

    await share(booted, ana, { kind: 'folder', id: box.id }, { viewers: [sam.id] });

    const trashed = await booted.restClient.post(
      '/api/drive/purge',
      { items: [{ kind: 'folder', id: box.id }], mode: 'trash' },
      { headers: ana.headers },
    );

    expect(trashed.status).toBe(200);

    for (const item of [
      { kind: 'folder' as const, id: box.id },
      { kind: 'file' as const, id: doc.id },
    ]) {
      const refused = await share(booted, ana, item, { editors: [sam.id], everyone: 'edit' });

      expect(refused.status).toBe(400);
      expect(refused.body.code).toBe('drive.invalid');
    }

    const patched = await booted.restClient.patch(
      `/api/folders/${box.id}?trash=true`,
      { editors: [sam.id], everyone: 'edit' },
      { headers: ana.headers },
    );

    expect(patched.status).toBe(200);

    const kept = await booted.frogbot.findByID({
      collection: 'folders',
      id: box.id,
      depth: 0,
      trash: true,
      overrideAccess: true,
    });

    expect(kept.viewers).toEqual([sam.id]);
    expect(kept.editors ?? []).toEqual([]);
    expect(kept.everyone ?? null).toBeNull();
  });

  it('refuses a viewer or a canShare-refused editor of a trashed item with 403, like restore does', async () => {
    const noshare = await signUp(booted, 'noshare');
    const box = await folder(booted, ana, 'Box');
    const item = { kind: 'folder' as const, id: box.id };

    await share(booted, ana, item, { viewers: [sam.id], editors: [noshare.id] });

    await booted.restClient.post(
      '/api/drive/purge',
      { items: [item], mode: 'trash' },
      { headers: ana.headers },
    );

    const restore = await booted.restClient.post(
      '/api/drive/restore',
      { items: [item] },
      { headers: sam.headers },
    );

    expect(restore.status).toBe(403);

    for (const person of [sam, noshare]) {
      const refused = await share(booted, person, item, { everyone: 'edit' });

      expect({ status: refused.status, code: refused.body.code }).toEqual({
        status: 403,
        code: 'drive.forbidden',
      });
    }
  });

  it('lets an all-access person past Drive but not past the collection, with their own views unchanged', async () => {
    const admin = await signUp(booted, 'admin');
    const adminBlocked = await signUp(booted, 'adminblocked');
    const box = await folder(booted, ana, 'Private');
    const doc = await file(booted, ana, { name: 'private.txt', parent: box.id });

    expect(await canRead(booted, admin, 'files', doc.id)).toBe(true);
    expect(await canRead(booted, admin, 'folders', box.id)).toBe(true);
    expect(await canRead(booted, adminBlocked, 'files', doc.id)).toBe(false);
    expect(await canRead(booted, adminBlocked, 'folders', box.id)).toBe(true);

    const browse = async (query: string) =>
      (
        await booted.restClient.get<{ items: unknown[] }>(`/api/drive/browse${query}`, {
          headers: admin.headers,
        })
      ).body.items;

    expect(await browse('')).toEqual([]);
    expect(await browse('?view=shared')).toEqual([]);

    const renamed = await booted.restClient.patch(
      `/api/files/${doc.id}`,
      { name: 'Renamed by admin' },
      { headers: admin.headers },
    );

    const trashed = await booted.restClient.post(
      '/api/drive/purge',
      { items: [{ kind: 'folder', id: box.id }], mode: 'trash' },
      { headers: admin.headers },
    );

    const deleted = await booted.restClient.post(
      '/api/drive/purge',
      { items: [{ kind: 'folder', id: box.id }], mode: 'delete' },
      { headers: admin.headers },
    );

    expect(renamed.status).toBe(200);
    expect(trashed.status).toBe(200);
    expect(deleted.status).toBe(200);
    expect(
      (await booted.frogbot.count({ collection: 'files', trash: true, overrideAccess: true }))
        .totalDocs,
    ).toBe(0);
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
