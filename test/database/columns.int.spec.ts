import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { updateColumns } from 'frogbot/internal';
import { compareAndSet } from 'frogbot/test';
import { createPayloadRequest } from 'payload';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { postsSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const PAST = '2020-01-01T00:00:00.000Z';

describe('Column writes that skip the document lifecycle', () => {
  let booted: BootedFrogBot;

  const oldPost = async () => {
    const doc = await booted.frogbot.create({
      collection: postsSlug,
      data: { title: 'Kept' },
      overrideAccess: true,
    });

    await booted.frogbot.db.updateOne({
      collection: postsSlug,
      id: doc.id,
      data: { updatedAt: PAST },
      returning: false,
    });

    return doc.id;
  };

  const updatedAt = async (id: number | string) => {
    const doc = (await booted.frogbot.db.findOne({
      collection: postsSlug,
      where: { id: { equals: id } },
    })) as { updatedAt?: unknown } | null;

    return new Date(String(doc?.updatedAt)).toISOString();
  };

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'database-columns');
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  it('updateColumns keeps updatedAt', async () => {
    const id = await oldPost();

    await updateColumns({
      req: await createPayloadRequest({ payload: booted.payload }),
      collection: postsSlug,
      where: { id: { equals: id } },
      data: { content: 'filled' },
    });

    expect(await updatedAt(id)).toBe(PAST);
  });

  it('compareAndSet with touch: false keeps updatedAt', async () => {
    const id = await oldPost();

    const set = await compareAndSet({
      req: await createPayloadRequest({ payload: booted.payload }),
      collection: postsSlug,
      where: { id: { equals: id } },
      data: { content: 'filled' },
      touch: false,
    });

    expect(set).toBe(true);
    expect(await updatedAt(id)).toBe(PAST);
  });
});
