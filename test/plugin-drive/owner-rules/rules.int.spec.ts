import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DriveBrowseResult } from '@frogbotai/plugin-drive';
import type { DocID } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { type DriveUser, file, folder, share, signUp } from '../shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe("Drive with the app's own sharing, read and later-plugin rules", () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;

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

  it("doesn't let someone canShare forbids share by creating or duplicating with grants", async () => {
    const box = await folder(booted, ana, 'Box');

    await share(booted, ana, { kind: 'folder', id: box.id }, [
      { to: 'user', user: sam.id, level: 'edit' },
    ]);

    const created = await booted.frogbot.create({
      collection: 'folders',
      data: { name: 'Open', _h_folders: box.id, grants: [{ to: 'everyone', level: 'edit' }] },
      depth: 0,
      user: sam.doc,
      overrideAccess: false,
    });

    expect((await stored('folders', created.id))?.grants ?? []).toEqual([]);

    const anas = await file(booted, ana, { name: 'a.txt', parent: box.id });

    await share(booted, ana, { kind: 'file', id: anas.id }, [{ to: 'everyone', level: 'view' }]);

    const copy = await booted.restClient.post<{ doc?: { id: DocID } }>(
      `/api/files/${anas.id}/duplicate`,
      {},
      { headers: sam.headers },
    );

    expect(copy.status).toBe(200);
    expect((await stored('files', copy.body.doc?.id as DocID))?.readers).not.toContain('everyone');
  });

  it("leaves a folder the app's read rule hides out of the breadcrumb", async () => {
    const parent = await folder(booted, ana, 'Hidden parent');
    const child = await folder(booted, ana, 'Child', parent.id);

    await booted.frogbot.update({
      collection: 'folders',
      id: parent.id,
      data: { grants: [{ to: 'user', user: sam.id, level: 'view' }] },
      overrideAccess: true,
    });

    const listed = await booted.restClient.get<DriveBrowseResult>(
      `/api/drive/browse?folder=${child.id}`,
      { headers: sam.headers },
    );

    expect(listed.status).toBe(200);
    expect(listed.body.breadcrumb.map(({ name }) => name)).toEqual(['Child']);
  });

  it("checks a later plugin's access rule before trashing a folder's contents", async () => {
    const box = await folder(booted, ana, 'Box');
    const locked = await file(booted, ana, { name: 'locked.txt', parent: box.id });
    const refused = await booted.restClient.post<{ code?: string }>(
      '/api/drive/purge',
      { folder: box.id, mode: 'trash' },
      { headers: ana.headers },
    );

    expect(refused.status).toBe(403);
    expect((await stored('files', locked.id))?.deletedAt ?? null).toBeNull();
  });
});
