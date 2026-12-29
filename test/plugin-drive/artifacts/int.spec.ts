import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DriveBrowseResult, DriveClientConfig, DriveEntry } from '@frogbotai/plugin-drive';
import type { AccessArgs, AccessResult, DocID } from 'frogbot';
import { CHAT_ARTIFACTS_SLUG, getPayloadConfig } from 'frogbot/internal';
import type { SanitizedDocumentPermissions } from 'payload';
import { afterAll, assert, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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

  const chatDeck = async ({ owned = true } = {}) => {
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
        ...(owned ? { owner: ana.id } : {}),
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

    return { chat, deck };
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
    sam = await signUp(booted, 'sam');
  });

  it('hides the raw files collection from the admin sidebar by default and exposes artifact kinds in config', async () => {
    const payloadConfig = await getPayloadConfig(booted.frogbot.config);
    const filesConfig = payloadConfig.collections?.find(({ slug }) => slug === 'files');

    expect(filesConfig?.admin?.group).toBe(false);

    const cfg = await booted.restClient.get<DriveClientConfig>('/api/drive/config', {
      headers: ana.headers,
    });

    expect(cfg.status).toBe(200);
    expect(cfg.body.artifactsSlug).toBe(CHAT_ARTIFACTS_SLUG);
    expect(cfg.body.artifactKinds?.map(({ slug, canCreate }) => ({ slug, canCreate }))).toEqual([
      { slug: 'document', canCreate: true },
      { slug: 'page', canCreate: true },
      { slug: 'slides', canCreate: true },
      { slug: 'chart', canCreate: false },
      { slug: 'starter-chart', canCreate: true },
    ]);
  });

  it('creates a structured kind only when it supplies starter content', async () => {
    const unavailable = await booted.restClient.post(
      '/api/drive/artifacts',
      { kind: 'chart' },
      { headers: ana.headers },
    );

    expect(unavailable.status).toBe(400);

    const created = await booted.restClient.post<{ entry: DriveEntry }>(
      '/api/drive/artifacts',
      { kind: 'starter-chart' },
      { headers: ana.headers },
    );

    expect(created.status).toBe(201);

    const saved = await booted.restClient.get<{ content: unknown }>(
      `/api/${CHAT_ARTIFACTS_SLUG}/${created.body.entry.id}`,
      { headers: ana.headers },
    );

    expect(saved.body.content).toEqual({ points: [1, 2] });
  });

  it('limits a reader of all chats to attached artifacts and the items shared with them', async () => {
    const reviewer = await signUp(booted, 'reviewer');
    const { chat, deck } = await chatDeck();
    const standalone = await booted.restClient.post<{ entry: DriveEntry }>(
      '/api/drive/artifacts',
      { kind: 'slides', title: 'Private deck' },
      { headers: ana.headers },
    );

    const read = (id: string | number) =>
      booted.restClient.get(`/api/${CHAT_ARTIFACTS_SLUG}/${id}`, { headers: reviewer.headers });

    expect(standalone.status).toBe(201);
    expect((await read(deck.id)).status).toBe(200);
    expect((await read(standalone.body.entry.id)).status).toBe(404);
    expect((await browse(reviewer, '?view=all')).body.items.map((item) => item.id)).toEqual([
      deck.id,
    ]);

    await booted.frogbot.delete({ collection: 'chats', id: chat.id, overrideAccess: true });

    expect((await read(deck.id)).status).toBe(404);
    expect((await browse(reviewer, '?view=all')).body.items).toEqual([]);

    const shared = await booted.restClient.post(
      '/api/drive/share',
      {
        item: { kind: 'artifact', id: deck.id },
        viewers: [reviewer.id],
        editors: [],
        everyone: null,
      },
      { headers: ana.headers },
    );

    expect(shared.status).toBe(200);
    expect((await read(deck.id)).status).toBe(200);
    expect((await read(standalone.body.entry.id)).status).toBe(404);
  });

  it('lets a direct editor save a deck inside a private folder without moving it', async () => {
    const board = await folder(booted, ana, 'Board');
    const other = await folder(booted, ana, 'Other');
    const created = await booted.restClient.post<{ entry: DriveEntry }>(
      '/api/drive/artifacts',
      { kind: 'slides', folder: board.id },
      { headers: ana.headers },
    );

    const id = created.body.entry.id;

    const access = () =>
      booted.restClient.post<SanitizedDocumentPermissions>(
        `/api/${CHAT_ARTIFACTS_SLUG}/access/${id}`,
        undefined,
        { headers: sam.headers },
      );

    const grant = (edit: boolean) =>
      booted.restClient.post(
        '/api/drive/share',
        {
          item: { kind: 'artifact', id },
          viewers: edit ? [] : [sam.id],
          editors: edit ? [sam.id] : [],
          everyone: null,
        },
        { headers: ana.headers },
      );

    const save = (parent: string | number) =>
      booted.restClient.patch(
        `/api/${CHAT_ARTIFACTS_SLUG}/${id}`,
        { title: 'Reviewed', _h_folders: parent },
        { headers: sam.headers },
      );

    expect((await grant(false)).status).toBe(200);

    const view = await access();

    expect(view.status).toBe(200);
    expect(view.body.update).toBeFalsy();
    expect((await browse(sam, '?view=shared')).body.items).toMatchObject([{ id, canEdit: false }]);
    expect((await save(board.id)).status).toBe(403);

    expect((await grant(true)).status).toBe(200);

    const edit = await access();
    const fields = edit.body.fields;

    expect(edit.status).toBe(200);
    expect(edit.body.update).toBeTruthy();
    expect((await browse(sam, '?view=shared')).body.items).toMatchObject([{ id, canEdit: true }]);
    expect(fields === true || fields?.content === true || fields?.content?.update).toBe(true);
    expect((await save(board.id)).status).toBe(200);
    expect((await save(other.id)).status).toBe(403);
  });

  it('restores an already trashed deck after its chat is deleted', async () => {
    const { chat, deck } = await chatDeck();
    const items = [{ kind: 'artifact', id: deck.id }];
    const trash = await booted.restClient.post(
      '/api/drive/purge',
      { items, mode: 'trash' },
      { headers: ana.headers },
    );

    expect(trash.status).toBe(200);

    const before = (await browse(ana, '?view=trash')).body.items[0];

    expect(before?.id).toBe(deck.id);

    await booted.frogbot.delete({ collection: 'chats', id: chat.id, overrideAccess: true });

    const after = (await browse(ana, '?view=trash')).body.items[0];

    expect(after).toMatchObject({ id: deck.id, deletedAt: before?.deletedAt, artifactChat: null });

    const restored = await booted.restClient.post(
      '/api/drive/restore',
      { items },
      { headers: ana.headers },
    );

    expect(restored.status).toBe(200);

    const read = await booted.restClient.get(`/api/${CHAT_ARTIFACTS_SLUG}/${deck.id}`, {
      headers: ana.headers,
    });

    expect(read.body).toMatchObject({
      id: deck.id,
      content: deck.content,
      revision: deck.revision,
    });
  });

  it('keeps a deck predating Drive with its chat owner, even if a different person deletes the chat', async () => {
    const { chat, deck } = await chatDeck({ owned: false });
    const unowned = await booted.frogbot.count({
      collection: CHAT_ARTIFACTS_SLUG,
      where: { owner: { exists: false } },
      overrideAccess: true,
    });

    expect(unowned.totalDocs).toBe(1);
    expect((await browse(ana, '?view=yours')).body.items).toMatchObject([
      { id: deck.id, owner: ana.id, artifactChat: chat.id },
    ]);

    await booted.frogbot.delete({
      collection: 'chats',
      id: chat.id,
      user: sam.doc,
      overrideAccess: true,
    });

    expect((await browse(ana, '?view=yours')).body.items).toMatchObject([
      { id: deck.id, owner: ana.id, artifactChat: null },
    ]);
    expect((await browse(sam, '?view=all')).body.items).toEqual([]);
  });

  it('keeps only the private chat uploads a surviving deck references', async () => {
    const { chat, deck } = await chatDeck();
    const reviewer = await signUp(booted, 'reviewer');
    const config = booted.frogbot.config.chat;

    assert(config.enabled);

    const upload = (name: string) => {
      const data = Buffer.from(name);

      return booted.frogbot.create({
        collection: config.assetsSlug,
        data: { chat: chat.id, owner: ana.id },
        file: { name, mimetype: 'text/plain', data, size: data.byteLength },
        overrideAccess: true,
      });
    };

    const linked = await upload('linked.txt');
    const embedded = await upload('embedded.txt');
    const pointer = await upload('pointer.txt');
    const unrelated = await upload('unrelated.txt');
    const read = (id: string | number, user: DriveUser) =>
      booted.restClient.get(`/api/${config.assetsSlug}/${id}?depth=0`, { headers: user.headers });

    await booted.frogbot.update({
      collection: CHAT_ARTIFACTS_SLUG,
      id: deck.id,
      data: {
        assets: [linked.id],
        content: {
          slides: [
            {
              id: 'cover',
              html: `<section><a href="${embedded.url}">Report</a> asset:${pointer.id} <a href="${unrelated.url}-copy">Other</a></section>`,
            },
          ],
        },
      },
      overrideAccess: true,
    });

    expect((await read(embedded.id, reviewer)).status).toBe(200);

    await booted.frogbot.delete({ collection: 'chats', id: chat.id, overrideAccess: true });

    for (const asset of [linked, embedded, pointer]) {
      const stored = await read(asset.id, ana);

      expect(stored.status).toBe(200);
      expect(stored.body).toMatchObject({ owner: ana.id, chat: null });
      expect((await read(asset.id, reviewer)).status).toBe(404);
    }

    expect((await read(unrelated.id, ana)).status).toBe(404);

    const download = (user: DriveUser) =>
      booted.frogbot.handleRequest(
        new Request(new URL(String(embedded.url), 'http://localhost'), { headers: user.headers }),
      );

    expect(await (await download(ana)).text()).toBe('embedded.txt');
    expect((await download(reviewer)).status).toBe(403);
  });

  it('searches inside the chosen client folder even when other folders and loose files match', async () => {
    for (const name of ['Client A', 'Client B']) {
      const client = await folder(booted, ana, name);
      const created = await booted.restClient.post(
        '/api/drive/artifacts',
        { kind: 'slides', title: 'Forecast', folder: client.id },
        { headers: ana.headers },
      );

      expect(created.status).toBe(201);
    }

    await file(booted, ana, { name: 'Forecast.txt' });
    const root = await browse(ana, '?view=all');
    const client = root.body.items.find((entry) => entry.name === 'Client A');
    const local = await browse(ana, `?folder=${client?.id}&q=Forecast`);

    expect(local.body.items).toMatchObject([{ name: 'Forecast', parent: client?.id }]);
    expect((await browse(ana, '?view=all&q=Forecast')).body.items).toHaveLength(3);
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
    const { chat, deck } = await chatDeck();

    const filed = await booted.restClient.post(
      '/api/drive/move',
      { items: [{ kind: 'artifact', id: deck.id }], to: board.id },
      { headers: ana.headers },
    );

    expect(filed.status).toBe(200);

    const inFolder = await booted.restClient.get<{ _h_folders: string | number }>(
      `/api/${CHAT_ARTIFACTS_SLUG}/${deck.id}?depth=0`,
      { headers: ana.headers },
    );

    expect(String(inFolder.body._h_folders)).toBe(String(board.id));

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
    expect(samSlides.body.items).toMatchObject([{ id: deck.id, canEdit: false }]);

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

    expect(starred.body.items).toMatchObject([{ id: deck.id, canEdit: true }]);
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

  it('answers for one artifact as it does for a list, through shares and moves', async () => {
    const lee = await signUp(booted, 'lee');
    const reviewer = await signUp(booted, 'reviewer');
    const people = [ana, sam, lee, reviewer];
    const top = await folder(booted, ana, 'Top');
    const inner = await folder(booted, ana, 'Inner', top.id);
    const open = await folder(booted, sam, 'Open');
    const { access } = booted.frogbot.collections[CHAT_ARTIFACTS_SLUG].config;
    const { deck } = await chatDeck();
    const { deck: unowned } = await chatDeck({ owned: false });
    const ids: DocID[] = [deck.id, unowned.id];

    for (let index = 0; index < 8; index += 1) await file(booted, sam, { name: `${index}.txt` });

    const place = (id: DocID, parent: DocID | null) =>
      booted.frogbot.db.updateOne({
        collection: CHAT_ARTIFACTS_SLUG,
        id,
        data: { _h_folders: parent },
        returning: false,
      });

    for (const parent of [undefined, top.id, inner.id, inner.id, open.id]) {
      const { body } = await booted.restClient.post<{ entry: DriveEntry }>(
        '/api/drive/artifacts',
        { kind: 'slides' },
        { headers: ana.headers },
      );

      if (parent !== undefined) await place(body.entry.id, parent);

      ids.push(body.entry.id);
    }

    const allowed = async (rule: AccessResult) => {
      if (rule === false) return [];

      const { docs } = await booted.frogbot.find({
        collection: CHAT_ARTIFACTS_SLUG,
        ...(rule === true ? {} : { where: rule }),
        depth: 0,
        trash: true,
        pagination: false,
        overrideAccess: true,
      });

      return docs.map(({ id }) => id);
    };

    const compare = async (stage: string) => {
      const seen = { allowed: 0, refused: 0 };

      for (const person of people) {
        const request = () => booted.frogbot.createRequest({ user: person.doc });
        const { body } = await booted.restClient.get<{ docs: { id: DocID }[] }>(
          `/api/${CHAT_ARTIFACTS_SLUG}?limit=0&depth=0`,
          { headers: person.headers },
        );

        const listed = body.docs.map(({ id }) => id);
        const editable = await allowed(await access.update({ req: await request() } as AccessArgs));

        for (const id of ids) {
          const { status } = await booted.restClient.get(`/api/${CHAT_ARTIFACTS_SLUG}/${id}`, {
            headers: person.headers,
          });

          const label = `${stage}: ${person.email} ${id}`;

          expect(status === 200, label).toBe(listed.includes(id));

          seen[status === 200 ? 'allowed' : 'refused'] += 1;

          if (id !== deck.id && id !== unowned.id) {
            const one = await allowed(
              await access.update({ req: await request(), id } as AccessArgs),
            );

            expect(one.includes(id), `${label} update`).toBe(editable.includes(id));
          }
        }
      }

      expect(seen.allowed).toBeGreaterThan(0);
      expect(seen.refused).toBeGreaterThan(0);
    };

    await compare('private');

    await share(booted, ana, { kind: 'folder', id: top.id }, { viewers: [sam.id] });
    await share(booted, ana, { kind: 'folder', id: inner.id }, { editors: [lee.id] });
    await share(booted, sam, { kind: 'folder', id: open.id }, { everyone: 'view' });
    await compare('shared');

    await place(deck.id, inner.id);
    await place(unowned.id, open.id);
    await place(ids[2], top.id);
    await place(ids[3], null);
    await compare('moved');

    await share(booted, ana, { kind: 'folder', id: top.id }, {});
    await compare('no longer shared');
  }, 120_000);
});
