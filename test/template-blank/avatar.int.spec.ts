import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Payload } from 'payload';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

type Doc = Record<string, unknown> & { id: number | string };

describe('blank template avatars under Drive', () => {
  let booted: BootedFrogBot;
  let payload: Payload;
  let ana: Doc;
  let ben: Doc;
  let photo: Doc;

  const as = (user: Doc) => ({ ...user, collection: 'users' as const });

  beforeAll(async () => {
    await rm(filesDir, { recursive: true, force: true });
    booted = await bootFrogBot(dirname, 'template-blank-avatar');
    payload = booted.payload;
    await clearAndSeed(booted.frogbot, 'empty');

    ana = await payload.create({
      collection: 'users',
      data: { email: 'ana@example.com', name: 'Ana', password: 'pw-template-blank' },
      overrideAccess: true,
    });

    ben = await payload.create({
      collection: 'users',
      data: { email: 'ben@example.com', name: 'Ben', password: 'pw-template-blank' },
      overrideAccess: true,
    });

    photo = await payload.create({
      collection: 'files',
      data: {},
      file: { data: PNG, mimetype: 'image/png', name: 'ana.png', size: PNG.length },
      overrideAccess: false,
      user: as(ana),
    });

    await payload.update({
      collection: 'users',
      id: ana.id,
      data: { avatar: photo.id },
      overrideAccess: false,
      user: as(ana),
    });
  });

  afterAll(async () => {
    await booted?.shutdown();
    await rm(filesDir, { recursive: true, force: true });
  });

  it("shows a teammate's photo to everyone signed in", async () => {
    const { docs } = await payload.find({
      collection: 'users',
      depth: 0,
      overrideAccess: false,
      user: as(ben),
      where: { id: { equals: ana.id } },
    });

    expect(docs[0]?.avatarURL).toBe(photo.url);
  });

  it('shows a small copy of a large photo, to the people who may read the file', async () => {
    const large = await sharp({
      create: { background: '#3acf6a', channels: 3, height: 1200, width: 1600 },
    })
      .jpeg()
      .toBuffer();

    const file = await payload.create({
      collection: 'files',
      data: {},
      file: { data: large, mimetype: 'image/jpeg', name: 'ben.jpg', size: large.length },
      overrideAccess: false,
      user: as(ben),
    });

    const { avatarURL } = await payload.update({
      collection: 'users',
      id: ben.id,
      data: { avatar: file.id },
      overrideAccess: false,
      user: as(ben),
    });

    const { body } = await booted.restClient.post<{ token: string }>('/api/users/login', {
      email: ana.email,
      password: 'pw-template-blank',
    });

    const teammate = { headers: { authorization: `JWT ${body.token}` } };

    expect(avatarURL).toBe('/api/files/file/ben-480x360.webp');
    expect((await booted.restClient.get(avatarURL as string, teammate)).status).toBe(200);
    expect((await booted.restClient.get(avatarURL as string)).status).toBe(403);

    await payload.update({
      collection: 'files',
      id: file.id,
      data: { everyone: null },
      overrideAccess: false,
      user: as(ben),
    });

    expect((await booted.restClient.get(avatarURL as string, teammate)).status).toBe(403);
  });

  it('shares a new upload with everyone to view, and an explicit choice wins', async () => {
    expect(photo.everyone).toBe('view');

    const privateFile = await payload.create({
      collection: 'files',
      data: { everyone: null },
      file: { data: PNG, mimetype: 'image/png', name: 'private.png', size: PNG.length },
      overrideAccess: false,
      user: as(ana),
    });

    expect(privateFile.everyone ?? null).toBeNull();
  });
});
