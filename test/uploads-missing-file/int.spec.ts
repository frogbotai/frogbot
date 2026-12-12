import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { adaptedSlug, adapterBody, localSlug, mixedSlug, uploadsRoot } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const imagePath = path.resolve(dirname, '../uploads/image.png');

type Slug = typeof localSlug | typeof adaptedSlug | typeof mixedSlug;

describe('a stored upload whose bytes are missing', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted?.shutdown();
    await rm(uploadsRoot, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  async function created(collection: Slug) {
    const doc = await booted.frogbot.create({
      collection,
      data: {},
      filePath: imagePath,
      overrideAccess: true,
    });

    return { filename: doc.filename as string, url: `${booted.baseUrl}${doc.url as string}` };
  }

  it('serves the file while it is on disk', async () => {
    const { url } = await created(localSlug);

    expect((await fetch(url)).status).toBe(200);
  });

  it('answers 404 upload.file-missing with the expected path once the bytes are gone', async () => {
    const { filename, url } = await created(localSlug);
    const filePath = path.join(uploadsRoot, localSlug, filename);

    await rm(filePath);

    const res = await fetch(url);
    const body = (await res.json()) as Record<string, unknown>;

    expect(res.status).toBe(404);
    expect(body).toMatchObject({
      code: 'upload.file-missing',
      detail: `File '${filename}' for collection '${localSlug}' isn't on disk at ${filePath}.`,
    });
    expect(body.hint).toContain('upload.staticDir');
  });

  it.each<Slug>([adaptedSlug, mixedSlug])(
    'leaves %s, served by a storage adapter, to the adapter',
    async (collection) => {
      const { filename, url } = await created(collection);

      await rm(path.join(uploadsRoot, collection, filename), { force: true });

      const res = await fetch(url);

      expect(res.status).toBe(200);
      expect(await res.text()).toBe(adapterBody);
    },
  );
});
