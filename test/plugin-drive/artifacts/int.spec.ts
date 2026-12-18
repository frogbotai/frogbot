import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DriveBrowseResult, DriveClientConfig, DriveEntry } from '@frogbotai/plugin-drive';
import { CHAT_ARTIFACTS_SLUG, getPayloadConfig } from 'frogbot/internal';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { type DriveUser, file, folder, share, signUp } from '../shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive artifacts & unified views', () => {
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

  it('hides the raw files collection from the admin sidebar by default and exposes artifact kinds in config', async () => {
    const payloadConfig = await getPayloadConfig(booted.frogbot.config);
    const filesConfig = payloadConfig.collections?.find(({ slug }) => slug === 'files');

    expect(filesConfig?.admin?.hidden).toBe(true);

    const cfg = await booted.restClient.get<DriveClientConfig>('/api/drive/config', {
      headers: ana.headers,
    });

    expect(cfg.status).toBe(200);
    expect(cfg.body.artifactsSlug).toBe(CHAT_ARTIFACTS_SLUG);
    expect(cfg.body.artifactKinds?.map(({ slug, canCreate }) => ({ slug, canCreate }))).toEqual([
      { slug: 'document', canCreate: true },
      { slug: 'page', canCreate: true },
      { slug: 'slides', canCreate: true },
    ]);
  });

  it('creates standalone slide decks and docs in Drive, lists them in view=all, and filters by type=artifact:slides', async () => {
    const launch = await folder(booted, ana, 'Q4 Launch');

    const createdSlides = await booted.restClient.post<{ entry: DriveEntry }>(
      '/api/drive/artifacts',
      { kind: 'slides', title: 'Series B Pitch', folder: launch.id },
      { headers: ana.headers },
    );

    expect(createdSlides.status).toBe(201);
    expect(createdSlides.body.entry.kind).toBe('artifact');
    expect(createdSlides.body.entry.artifactKind).toBe('slides');
    expect(createdSlides.body.entry.preview).toMatchObject({
      kind: 'slides',
      slideCount: 1,
      headline: 'Untitled presentation',
      background: '#0f172a',
    });

    const createdDoc = await booted.restClient.post<{ entry: DriveEntry }>(
      '/api/drive/artifacts',
      { kind: 'document', title: 'Launch Memo' },
      { headers: ana.headers },
    );

    expect(createdDoc.status).toBe(201);

    await file(booted, ana, { name: 'notes.txt' });

    const rootAll = await browse(ana, '?view=all');

    expect(rootAll.body.items.map(({ kind, name }) => `${kind}:${name}`)).toEqual([
      'folder:Q4 Launch',
      'file:notes.txt',
      'artifact:Launch Memo',
    ]);

    const slidesOnly = await browse(ana, '?view=all&type=artifact:slides');

    expect(slidesOnly.body.items.map(({ kind, name }) => `${kind}:${name}`)).toEqual([
      'artifact:Series B Pitch',
    ]);
  });

  it('inherits folder sharing onto artifacts, supports rename/star/trash/restore, and keeps artifacts when their chat is deleted', async () => {
    const board = await folder(booted, ana, 'Board Decks');

    const chat = await booted.frogbot.create({
      collection: 'chats',
      data: { agent: 'general', title: 'Board prep', user: ana.id },
      overrideAccess: true,
    });

    const deck = await booted.frogbot.create({
      collection: CHAT_ARTIFACTS_SLUG,
      data: {
        kind: 'slides',
        title: 'Dec Board Deck',
        chat: chat.id,
        owner: ana.id,
        content: {
          v: 5,
          size: '16:9',
          slides: [
            {
              id: 'cover',
              html: '<section id="cover" style="background:#112233"><h1>Board Update</h1></section>',
            },
          ],
        },
      },
      overrideAccess: true,
    });

    const filed = await booted.restClient.post<{ entry: DriveEntry }>(
      '/api/drive/artifacts/file',
      { id: deck.id, folder: board.id },
      { headers: ana.headers },
    );

    expect(filed.status).toBe(200);
    expect(String(filed.body.entry.parent)).toBe(String(board.id));

    const denied = await booted.restClient.get(`/api/${CHAT_ARTIFACTS_SLUG}/${deck.id}`, {
      headers: sam.headers,
    });

    expect(denied.status).toBe(404);

    await share(booted, ana, { kind: 'folder', id: board.id }, { viewers: [sam.id] });

    const samRead = await booted.restClient.get<{ title: string }>(
      `/api/${CHAT_ARTIFACTS_SLUG}/${deck.id}`,
      { headers: sam.headers },
    );

    expect(samRead.status).toBe(200);
    expect(samRead.body.title).toBe('Dec Board Deck');

    const samSlides = await browse(sam, '?view=all&type=artifact:slides');

    expect(samSlides.body.items.map(({ name }) => name)).toEqual(['Dec Board Deck']);

    const renamed = await booted.restClient.post(
      '/api/drive/rename',
      { item: { kind: 'artifact', id: deck.id }, name: 'Q4 Board Deck' },
      { headers: ana.headers },
    );

    expect(renamed.status).toBe(200);

    await booted.restClient.post(
      '/api/drive/mark',
      { item: { kind: 'artifact', id: deck.id }, starred: true },
      { headers: ana.headers },
    );

    const starred = await browse(ana, '?view=starred');

    expect(starred.body.items.map(({ kind, name }) => `${kind}:${name}`)).toEqual([
      'artifact:Q4 Board Deck',
    ]);

    await booted.frogbot.delete({
      collection: 'chats',
      id: chat.id,
      overrideAccess: true,
    });

    const survived = await booted.restClient.get<{ title: string; chat: unknown }>(
      `/api/${CHAT_ARTIFACTS_SLUG}/${deck.id}`,
      { headers: ana.headers },
    );

    expect(survived.status).toBe(200);
    expect(survived.body.title).toBe('Q4 Board Deck');
    expect(survived.body.chat ?? null).toBeNull();

    const trashed = await booted.restClient.post<{ count: number }>(
      '/api/drive/purge',
      { folder: board.id, mode: 'trash' },
      { headers: ana.headers },
    );

    expect(trashed.status).toBe(200);
    expect(trashed.body.count).toBe(2);
    expect((await browse(ana, `?folder=${board.id}`)).status).toBe(404);

    const restored = await booted.restClient.post<{ count: number }>(
      '/api/drive/restore',
      { items: [{ kind: 'folder', id: board.id }] },
      { headers: ana.headers },
    );

    expect(restored.status).toBe(200);
    expect(restored.body.count).toBe(2);
    expect((await browse(ana, `?folder=${board.id}`)).body.items.map(({ name }) => name)).toEqual([
      'Q4 Board Deck',
    ]);
  });
});
