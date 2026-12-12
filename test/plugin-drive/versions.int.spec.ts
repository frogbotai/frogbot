import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DocID } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { canRead, type DriveUser, file, folder, share, signUp, staticDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive versions and duplicates', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;

  const versions = async (id: DocID) =>
    (
      await booted.frogbot.findVersions({
        collection: 'files',
        where: { parent: { equals: id } },
        sort: '-updatedAt',
        depth: 0,
        overrideAccess: true,
      })
    ).docs as { id: DocID; version: { filename?: string } }[];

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

  const restore = (as: DriveUser, body: Record<string, unknown>) =>
    booted.restClient.post<{ code?: string; data?: { latestVersion?: DocID } }>(
      '/api/drive/restore-version',
      body,
      { headers: as.headers },
    );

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

  it('keeps a version per upload, and lets an editor upload a new one but not a viewer', async () => {
    const doc = await file(booted, ana, { text: 'first' });

    await share(booted, ana, { kind: 'file', id: doc.id }, [
      { to: 'user', user: sam.id, level: 'view' },
    ]);

    await expect(upload(doc.id, sam, 'from sam')).rejects.toThrow();

    const before = (await versions(doc.id)).length;

    await upload(doc.id, ana, 'second');

    expect((await versions(doc.id)).length).toBe(before + 1);
  });

  it("keeps the file's current sharing and folder when an older version is restored", async () => {
    const box = await folder(booted, ana, 'Box');
    const doc = await file(booted, ana, { text: 'first' });

    await share(booted, ana, { kind: 'file', id: doc.id }, [
      { to: 'user', user: sam.id, level: 'view' },
    ]);

    const [shared] = await versions(doc.id);

    await share(booted, ana, { kind: 'file', id: doc.id }, []);

    await booted.restClient.post(
      '/api/drive/move',
      { items: [{ kind: 'file', id: doc.id }], to: box.id },
      { headers: ana.headers },
    );

    const [latest] = await versions(doc.id);
    const restored = await restore(ana, {
      id: doc.id,
      version: shared.id,
      expectedVersion: latest.id,
    });

    expect(restored.status).toBe(200);
    expect(await canRead(booted, sam, 'files', doc.id)).toBe(false);

    const current = await booted.frogbot.findByID({
      collection: 'files',
      id: doc.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(current._h_folders).toBe(box.id);
  });

  it('refuses a restore when someone saved since, naming the latest version, then restores', async () => {
    const doc = await file(booted, ana, { text: 'first' });
    const [first] = await versions(doc.id);

    await upload(doc.id, ana, 'second');

    const [seen] = await versions(doc.id);

    await upload(doc.id, ana, 'third');

    const [latest] = await versions(doc.id);
    const stale = await restore(ana, { id: doc.id, version: first.id, expectedVersion: seen.id });

    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('drive.version-conflict');
    expect(String(stale.body.data?.latestVersion)).toBe(String(latest.id));

    const restored = await restore(ana, {
      id: doc.id,
      version: first.id,
      expectedVersion: latest.id,
    });

    expect(restored.status).toBe(200);
    expect((await versions(doc.id)).length).toBe(4);
  });

  it("refuses a restore by someone who can't edit the file", async () => {
    const doc = await file(booted, ana, { text: 'first' });
    const [first] = await versions(doc.id);

    await share(booted, ana, { kind: 'file', id: doc.id }, [
      { to: 'user', user: sam.id, level: 'view' },
    ]);

    const [latest] = await versions(doc.id);
    const refused = await restore(sam, {
      id: doc.id,
      version: first.id,
      expectedVersion: latest.id,
    });

    expect(refused.status).toBe(403);
  });

  it("doesn't add file versions when a folder's sharing recomputes the files inside it", async () => {
    const box = await folder(booted, ana, 'Box');
    const doc = await file(booted, ana, { parent: box.id });
    const before = (await versions(doc.id)).length;

    await share(booted, ana, { kind: 'folder', id: box.id }, [{ to: 'everyone', level: 'view' }]);

    expect((await versions(doc.id)).length).toBe(before);
  });

  it('stores a sha256 per upload and names a readable file with the same bytes', async () => {
    const original = await file(booted, ana, { name: 'report.txt', text: 'same bytes' });

    expect(original.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(original.duplicateOf).toBeUndefined();

    const copy = await file(booted, ana, { name: 'copy.txt', text: 'same bytes' });

    expect(copy.sha256).toBe(original.sha256);
    expect(copy.duplicateOf).toEqual({ id: original.id, filename: original.filename });

    const theirs = await file(booted, sam, { name: 'mine.txt', text: 'same bytes' });

    expect(theirs.duplicateOf).toBeUndefined();
  });
});
