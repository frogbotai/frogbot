import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBotRequest } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type BootedFrogBot, bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { fieldPaths, pageInputSchema, pageSchema, readMedia } from './app/server.js';
import { mediaDir } from './config.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

let booted: BootedFrogBot;
let req: FrogBotRequest;

beforeAll(async () => {
  booted = await bootFrogBot(dirname, 'public-api-schema');
  req = await booted.frogbot.createRequest();
});

beforeEach(async () => {
  await clearAndSeed(booted.frogbot, 'empty');
});

afterAll(async () => {
  await booted?.shutdown();
  await rm(mediaDir, { recursive: true, force: true });
});

describe('req.frogbot.collections[slug].config', () => {
  it('is the collection config Payload runs, not a copy', () => {
    expect(req.frogbot.collections.pages.config).toBe(booted.payload.collections.pages.config);
  });

  it('holds flattened fields, drafts, labels, upload and access', () => {
    const payloadPages = booted.payload.collections.pages.config;
    const schema = pageSchema(req);

    expect(schema.flattened).toEqual(
      payloadPages.flattenedFields.map((field) => `${field.name}:${field.type}`),
    );
    expect(schema.flattened).toEqual(
      expect.arrayContaining(['title:text', 'layout:blocks', 'seo:group']),
    );
    expect(schema.drafts).toBe(true);
    expect(schema.labels).toEqual({ singular: 'Page', plural: 'Pages' });
    expect(schema.upload).toBe(mediaDir);
    expect(schema.pageUpload).toBe(false);
    expect(schema.pageAuth).toBe(false);
    expect(schema.readAccess).toBe('function');
  });
});

describe('req.frogbot.config', () => {
  it('holds the routes, cookie prefix, server URL, custom and blocks Payload holds', () => {
    const schema = pageSchema(req);
    const { config } = booted.payload;

    expect(schema.api).toBe(config.routes.api);
    expect(schema.api).toBe('/api');
    expect(schema.admin).toBe(config.routes.admin);
    expect(schema.cookiePrefix).toBe(config.cookiePrefix);
    expect(schema.cookiePrefix).toBe('frogbot');
    expect(schema.serverURL).toBe('https://app.test');
    expect(schema.custom).toEqual({ site: 'public-api' });
    expect(schema.blocks).toEqual(config.blocks?.map((block) => block.slug));
    expect(schema.blocks).toContain('quote');
  });
});

describe('traverseFields', () => {
  it('walks every field, into blocks named by slug', () => {
    expect(fieldPaths(req)).toEqual(
      expect.arrayContaining([
        'title:text',
        'layout:blocks',
        'layout.image:upload',
        'layout.text:textarea',
        'seo:group',
        'seo.description:textarea',
      ]),
    );
  });
});

describe('getCollectionInputSchema', () => {
  it('returns the JSON schema a create accepts', () => {
    const schema = pageInputSchema(req);

    expect(schema?.properties).toHaveProperty('title');
    expect(schema?.required).toContain('title');
  });
});

describe('readStoredBytes', () => {
  it('reads an upload’s bytes from storage', async () => {
    const text = Buffer.from('hello from storage');
    const media = await booted.frogbot.create({
      collection: 'media',
      data: {},
      file: { data: text, mimetype: 'text/plain', name: 'hello.txt', size: text.length },
      overrideAccess: true,
    });

    await expect(readMedia(req, media.id)).resolves.toBe('hello from storage');
  });
});
