import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DocID } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { type DriveUser, file, folder, share, signUp } from '../shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe("Drive purge with the app's own owner-only rules", () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;

  const stored = (collection: 'files' | 'folders', id: DocID) =>
    booted.frogbot
      .findByID({ collection, id, depth: 0, trash: true, overrideAccess: true })
      .catch(() => undefined);

  const purge = (as: DriveUser, folderId: DocID, mode: 'trash' | 'delete') =>
    booted.restClient.post<{ code?: string }>(
      '/api/drive/purge',
      { folder: folderId, mode },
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
    sam = await signUp(booted, 'sam', ['sales']);
  });

  it('refuses a delete purge, and keeps everything, when the app forbids deleting a file inside', async () => {
    const box = await folder(booted, ana, 'Box');
    const anas = await file(booted, ana, { name: 'anas.txt', parent: box.id });

    await share(booted, ana, { kind: 'folder', id: box.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
    ]);

    const samsFile = await file(booted, sam, { name: 'sams.txt', parent: box.id });
    const deletedAt = new Date().toISOString();

    for (const [collection, id] of [
      ['folders', box.id],
      ['files', anas.id],
      ['files', samsFile.id],
    ] as const) {
      await booted.frogbot.db.updateOne({ collection, id, data: { deletedAt }, returning: false });
    }

    const refused = await purge(ana, box.id, 'delete');

    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('drive.forbidden');
    expect(await stored('files', samsFile.id)).toBeDefined();
    expect(await stored('files', anas.id)).toBeDefined();
    expect(await stored('folders', box.id)).toBeDefined();
  });

  it('refuses a trash purge, and trashes nothing, when the app forbids updating a file inside', async () => {
    const box = await folder(booted, ana, 'Box');
    const anas = await file(booted, ana, { name: 'anas.txt', parent: box.id });

    await share(booted, ana, { kind: 'folder', id: box.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
    ]);

    const refused = await purge(sam, box.id, 'trash');

    expect(refused.status).toBe(403);
    expect((await stored('files', anas.id))?.deletedAt ?? null).toBeNull();
    expect((await stored('folders', box.id))?.deletedAt ?? null).toBeNull();

    const trashed = await purge(ana, box.id, 'trash');

    expect(trashed.status).toBe(200);
    expect((await stored('files', anas.id))?.deletedAt).toBeTruthy();
  });
});
