import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Payload } from 'payload';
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
