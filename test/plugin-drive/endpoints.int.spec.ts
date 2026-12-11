import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DriveBrowseResult } from '@frogbotai/plugin-drive';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { canRead, type DriveUser, file, folder, share, signUp, staticDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive endpoints', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;

  const browse = (as: DriveUser, query = '') =>
    booted.restClient.get<DriveBrowseResult & { code?: string }>(`/api/drive/browse${query}`, {
      headers: as.headers,
    });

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

  it('uploads a file into a folder whether the multipart body sends its id as text or a number', async () => {
    const board = await folder(booted, ana, 'Board Materials');

    for (const parent of [String(board.id), board.id]) {
      const body = new FormData();

      body.set('_payload', JSON.stringify({ _h_folders: parent }));
      body.set('file', new Blob(['Q4 memo'], { type: 'text/plain' }), `memo-${typeof parent}.txt`);

      const response = await booted.frogbot.handleRequest(
        new Request('http://localhost/api/files', {
          method: 'POST',
          headers: ana.headers,
          body,
        }),
      );

      const json = (await response.json()) as { doc?: { _h_folders?: unknown }; errors?: unknown };

      expect(response.status, JSON.stringify(json.errors)).toBe(201);
      expect(
        String(
          json.doc?._h_folders && typeof json.doc._h_folders === 'object'
            ? (json.doc._h_folders as { id: unknown }).id
            : json.doc?._h_folders,
        ),
      ).toBe(String(board.id));
    }

    const listed = await browse(ana, `?folder=${board.id}`);

    expect(listed.body.items.map((item) => item.name).sort()).toEqual([
      'memo-number.txt',
      'memo-string.txt',
    ]);
  });

  it('lists child folders, then files, sorted, with the breadcrumb above the folder', async () => {
    const top = await folder(booted, ana, 'Top');
    const inner = await folder(booted, ana, 'Inner', top.id);

    await folder(booted, ana, 'beta', inner.id);
    await folder(booted, ana, 'Alpha', inner.id);
    await file(booted, ana, { name: 'b.txt', parent: inner.id });
    await file(booted, ana, { name: 'a.txt', parent: inner.id });
    await file(booted, ana, { name: 'elsewhere.txt' });

    const listed = await browse(ana, `?folder=${inner.id}`);

    expect(listed.status).toBe(200);
    expect(listed.body.breadcrumb.map(({ name }) => name)).toEqual(['Top', 'Inner']);
    expect(listed.body.items.map(({ kind, name }) => `${kind}:${name}`)).toEqual([
      'folder:Alpha',
      'folder:beta',
      'file:a.txt',
      'file:b.txt',
    ]);
    expect(listed.body.nextCursor).toBeNull();

    const root = await browse(ana);

    expect(root.body.items.map(({ name }) => name)).toEqual(['Top', 'elsewhere.txt']);
  });

  it('pages folders then files through the cursor without repeats', async () => {
    const box = await folder(booted, ana, 'Box');

    for (const name of ['f1', 'f2', 'f3']) await folder(booted, ana, name, box.id);

    for (const name of ['a.txt', 'b.txt', 'c.txt']) {
      await file(booted, ana, { name, parent: box.id });
    }

    const seen: string[] = [];
    let cursor: string | null = null;

    do {
      const listed: Awaited<ReturnType<typeof browse>> = await browse(
        ana,
        `?folder=${box.id}&limit=2&sort=-name${cursor ? `&cursor=${cursor}` : ''}`,
      );

      expect(listed.body.items.length).toBeLessThanOrEqual(2);

      seen.push(...listed.body.items.map(({ name }) => name));
      cursor = listed.body.nextCursor;
    } while (cursor);

    expect(seen).toEqual(['f3', 'f2', 'f1', 'c.txt', 'b.txt', 'a.txt']);
  });

  it("shows only what the person can read, and hides a folder they can't open", async () => {
    const mine = await folder(booted, ana, 'Private');

    await file(booted, ana, { name: 'secret.txt', parent: mine.id });

    expect((await browse(sam)).body.items).toEqual([]);

    const denied = await browse(sam, `?folder=${mine.id}`);

    expect(denied.status).toBe(404);
    expect(denied.body.code).toBe('drive.not-found');
  });

  it('matches names across Drive with q, and lists the trashed folder for its contents with view=trash', async () => {
    const box = await folder(booted, ana, 'Box');

    await file(booted, ana, { name: 'budget-2026.txt', parent: box.id });
    await file(booted, ana, { name: 'notes.txt' });

    const found = await browse(ana, '?q=budget');

    expect(found.body.items.map(({ name }) => name)).toEqual(['budget-2026.txt']);

    await booted.restClient.post(
      '/api/drive/purge',
      { folder: box.id, mode: 'trash' },
      { headers: ana.headers },
    );

    const trash = await browse(ana, '?view=trash');

    expect(trash.body.items.map(({ name }) => name)).toEqual(['Box']);
    expect((await browse(ana)).body.items.map(({ name }) => name)).toEqual(['notes.txt']);
  });

  it('finds a file deep inside a folder shared with the person, and lists it in that folder', async () => {
    const box = await folder(booted, ana, 'Box');
    const inner = await folder(booted, ana, 'Inner', box.id);

    await file(booted, ana, { name: 'budget-2026.txt', parent: inner.id });
    await file(booted, ana, { name: 'budget-private.txt' });

    expect((await browse(sam, '?q=budget')).body.items).toEqual([]);

    await share(booted, ana, { kind: 'folder', id: box.id }, { viewers: [sam.id] });

    const found = await browse(sam, '?q=budget');
    const listed = await browse(sam, `?folder=${inner.id}`);

    expect(found.body.items.map(({ name }) => name)).toEqual(['budget-2026.txt']);
    expect(listed.body.items.map(({ name }) => name)).toEqual(['budget-2026.txt']);
    expect(listed.body.breadcrumb.map(({ name }) => name)).toEqual(['Box', 'Inner']);
  });

  it('trashes a folder subtree, then deletes it for good with its stored files', async () => {
    const box = await folder(booted, ana, 'Box');
    const inner = await folder(booted, ana, 'Inner', box.id);
    const deep = await file(booted, ana, { name: 'deep.txt', parent: inner.id });

    await share(booted, ana, { kind: 'folder', id: box.id }, { viewers: [sam.id] });

    const refused = await booted.restClient.post(
      '/api/drive/purge',
      { folder: box.id, mode: 'trash' },
      { headers: sam.headers },
    );

    expect(refused.status).toBe(403);

    const trashed = await booted.restClient.post<{ count: number }>(
      '/api/drive/purge',
      { folder: box.id, mode: 'trash' },
      { headers: ana.headers },
    );

    expect(trashed.status).toBe(200);
    expect(trashed.body.count).toBe(3);
    expect(await canRead(booted, ana, 'files', deep.id)).toBe(false);

    expect(existsSync(path.join(staticDir, String(deep.filename)))).toBe(true);

    const deleted = await booted.restClient.post(
      '/api/drive/purge',
      { folder: box.id, mode: 'delete' },
      { headers: ana.headers },
    );

    expect(deleted.body).toEqual({ mode: 'delete', count: 3 });

    const left = await booted.frogbot.count({
      collection: 'files',
      where: { id: { equals: deep.id } },
      trash: true,
      overrideAccess: true,
    });

    expect(left.totalDocs).toBe(0);
    expect(existsSync(path.join(staticDir, String(deep.filename)))).toBe(false);
  });

  it('refuses a signed-out caller and a malformed body', async () => {
    expect((await booted.restClient.get('/api/drive/browse')).status).toBe(401);

    const bad = await booted.restClient.post<{ code?: string }>(
      '/api/drive/move',
      { items: [{ kind: 'page', id: 1 }], to: null },
      { headers: ana.headers },
    );

    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('drive.invalid');
  });
});
