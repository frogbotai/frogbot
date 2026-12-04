import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { toPayloadRequest } from 'frogbot/internal';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { agentSlug, chatsSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('consult chats: left out of the lists a person sees', () => {
  let booted: BootedFrogBot;
  let ownerId: number;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'consult-chats');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    const owner = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'owner@consult-chats.test', password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    ownerId = owner.id;
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  async function serverChat(data: Record<string, unknown>) {
    return booted.frogbot.create({
      collection: chatsSlug,
      data: { agent: agentSlug, user: ownerId, ...data },
      overrideAccess: true,
    });
  }

  it("leaves consults out of the admin chats list a person's View all opens", async () => {
    const parent = await serverChat({ title: 'Planning' });
    const consult = await serverChat({
      title: 'Ask finance',
      parentChat: parent.id,
      kind: 'consult',
    });

    const ownerDoc = await booted.frogbot.findByID({
      collection: usersSlug,
      id: ownerId,
      depth: 0,
      overrideAccess: true,
    });

    const req = await booted.frogbot.createRequest({
      user: { ...ownerDoc, collection: usersSlug },
    });

    const baseFilter = await booted.payload.collections[chatsSlug].config.admin.baseFilter?.({
      limit: 10,
      page: 1,
      req: toPayloadRequest(req),
      sort: '',
    });

    const listed = await booted.frogbot.find({
      collection: chatsSlug,
      depth: 0,
      limit: 10,
      ...(baseFilter ? { where: baseFilter } : {}),
      req,
      overrideAccess: false,
    });

    const ids = listed.docs.map(({ id }) => id);

    expect(ids).toContain(parent.id);
    expect(ids).not.toContain(consult.id);
  });
});
