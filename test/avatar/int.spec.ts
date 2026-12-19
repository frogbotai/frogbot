import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Payload } from 'payload';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesSlug, membersSlug, staffSlug, staticDir, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const password = 'frogbot-avatar-password';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

type Doc = Record<string, unknown> & { id: number | string };

describe('avatarField', () => {
  let booted: BootedFrogBot;
  let payload: Payload;
  let ana: Doc;
  let ben: Doc;
  let photo: Doc;
  let notes: Doc;

  const upload = async (name: string, data: Buffer, mimetype: string) =>
    payload.create({
      collection: filesSlug,
      data: {},
      file: { data, mimetype, name, size: data.length },
    });

  beforeAll(async () => {
    await rm(staticDir, { recursive: true, force: true });
    booted = await bootFrogBot(dirname);
    payload = booted.payload;
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    ana = await payload.create({
      collection: usersSlug,
      data: { email: 'ana@example.com', password, name: 'Ana' },
    });

    ben = await payload.create({
      collection: usersSlug,
      data: { email: 'ben@example.com', password, name: 'Ben' },
    });

    photo = await upload('ana.png', PNG, 'image/png');
    notes = await upload('notes.txt', Buffer.from('not a picture'), 'text/plain');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await booted?.shutdown();
    await rm(staticDir, { recursive: true, force: true });
  });

  it("returns the photo's URL as avatarURL at depth 0, and null without a photo", async () => {
    await payload.update({
      collection: usersSlug,
      id: ana.id,
      data: { avatar: photo.id },
      overrideAccess: true,
    });

    const { docs } = await payload.find({ collection: usersSlug, depth: 0, sort: 'name' });

    expect(docs.map(({ avatar, avatarURL }) => ({ avatar, avatarURL }))).toEqual([
      { avatar: photo.id, avatarURL: photo.url },
      { avatar: null, avatarURL: null },
    ]);
    expect(photo.url).toEqual(expect.stringContaining('ana.png'));
  });

  it('returns avatarURL when the photo is populated too', async () => {
    await payload.update({
      collection: usersSlug,
      id: ana.id,
      data: { avatar: photo.id },
      overrideAccess: true,
    });

    const user = await payload.findByID({ collection: usersSlug, id: ana.id, depth: 1 });

    expect(user.avatarURL).toBe(photo.url);
    expect(user.avatar).toMatchObject({ id: photo.id });
  });

  it.each([0, 1])(
    'loads the photos of a users list at depth %i in one file query',
    async (depth) => {
      await Promise.all(
        ['cy', 'di', 'ed', 'fa', 'gus', 'hal'].map(async (name) => {
          const user = await payload.create({
            collection: usersSlug,
            data: { email: `${name}@example.com`, password, name },
          });

          const file = await upload(`${name}.png`, PNG, 'image/png');

          await payload.update({
            collection: usersSlug,
            id: user.id,
            data: { avatar: file.id },
            overrideAccess: true,
          });
        }),
      );

      const find = vi.spyOn(payload.db, 'find');
      const findOne = vi.spyOn(payload.db, 'findOne');
      const fileQueries = (spy: typeof find | typeof findOne) =>
        spy.mock.calls.filter(([args]) => args.collection === filesSlug).length;

      const { docs } = await payload.find({ collection: usersSlug, depth, limit: 0 });

      expect(docs.filter(({ avatarURL }) => avatarURL)).toHaveLength(6);
      expect({ find: fileQueries(find), findOne: fileQueries(findOne) }).toEqual({
        find: 1,
        findOne: 0,
      });
    },
  );

  it('returns avatarURL when a select names the photo and avatarURL, as people pickers do', async () => {
    await payload.update({
      collection: usersSlug,
      id: ana.id,
      data: { avatar: photo.id },
      overrideAccess: true,
    });

    const { docs } = await payload.find({
      collection: usersSlug,
      depth: 0,
      select: { avatar: true, avatarURL: true, email: true, name: true },
      where: { id: { equals: ana.id } },
    });

    expect(docs[0]).toMatchObject({ avatarURL: photo.url, email: 'ana@example.com' });
  });

  it('does not store avatarURL', async () => {
    await payload.update({
      collection: usersSlug,
      id: ben.id,
      data: { avatarURL: 'https://example.com/x.png' },
      overrideAccess: true,
    });

    const user = await payload.findByID({ collection: usersSlug, id: ben.id, depth: 0 });

    expect(user.avatarURL).toBeNull();
  });

  it('refuses a file that is not an image', async () => {
    await expect(
      payload.update({
        collection: usersSlug,
        id: ben.id,
        data: { avatar: notes.id },
        overrideAccess: true,
      }),
    ).rejects.toThrow(/invalid: Avatar/i);
  });

  it("lets a user set their own photo under the app's access, and not another user's", async () => {
    const own = await payload.update({
      collection: usersSlug,
      id: ben.id,
      data: { avatar: photo.id },
      overrideAccess: false,
      user: { ...ben, collection: usersSlug },
      depth: 0,
    });

    expect(own.avatar).toBe(photo.id);

    await expect(
      payload.update({
        collection: usersSlug,
        id: ana.id,
        data: { avatar: photo.id },
        overrideAccess: false,
        user: { ...ben, collection: usersSlug },
      }),
    ).rejects.toThrow();

    const anaNow = await payload.findByID({ collection: usersSlug, id: ana.id, depth: 0 });

    expect(anaNow.avatar).toBeNull();
  });

  it('saves a signed-in user who has a photo at the default depth, locally and over REST', async () => {
    const user = { ...ben, collection: usersSlug };

    const saved = await payload.update({
      collection: usersSlug,
      id: ben.id,
      data: { name: 'Ben', avatar: photo.id },
      overrideAccess: false,
      user,
    });

    expect(saved.avatarURL).toBe(photo.url);

    const login = await booted.restClient.post<{ token: string }>(`/api/${usersSlug}/login`, {
      email: 'ben@example.com',
      password,
    });

    const response = await booted.restClient.patch<{ doc: Doc }>(
      `/api/${usersSlug}/${ben.id}`,
      { name: 'Benjamin' },
      { headers: { Authorization: `JWT ${login.body.token}` } },
    );

    expect(response.status).toBe(200);
    expect(response.body.doc.avatarURL).toBe(photo.url);
  });

  it("hides avatarURL when the avatar field's read access hides the photo", async () => {
    await payload.create({
      collection: staffSlug,
      data: { email: 'dee@example.com', password, avatar: photo.id },
      overrideAccess: true,
    });

    const { docs } = await payload.find({
      collection: staffSlug,
      depth: 0,
      overrideAccess: false,
      user: { ...ana, collection: usersSlug },
    });

    expect(docs[0]).not.toHaveProperty('avatar');
    expect(docs[0]).not.toHaveProperty('avatarURL');
  });

  it('adds nothing to a users collection that does not list the field', async () => {
    const member = await payload.create({
      collection: membersSlug,
      data: { email: 'cy@example.com', password, name: 'Cy' },
    });

    expect(member).not.toHaveProperty('avatar');
    expect(member).not.toHaveProperty('avatarURL');
  });
});
