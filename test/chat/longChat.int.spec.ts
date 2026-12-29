import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { UIMessage } from 'ai';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadChatThread } from '../../packages/ui/src/admin/views/Chat/chatViewProps.js';
import { createRestChatAdapter } from '../../packages/ui/src/chat/rest/adapter.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { agentSlug, chatsSlug, messagesSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const email = 'owner@frogbot.local';
const password = 'frogbot-int-password';
const total = 503;
const ids = Array.from({ length: total }, (_, index) => `m-${String(index).padStart(4, '0')}`);
const compactionId = ids[total - 3];

function createdAt(index: number) {
  const second = index >= total - 2 ? total - 2 : index;

  return new Date(Date.UTC(2026, 0, 1) + second * 1000).toISOString();
}

function parts(id: string): UIMessage['parts'] {
  if (id !== compactionId) return [{ type: 'text', text: id }];

  return [
    {
      type: 'data-compaction',
      id,
      data: { status: 'done', reason: 'manual', summary: 'Earlier frogs', keepFrom: ids[2] },
    },
  ];
}

describe('a chat with more than 500 messages', () => {
  let booted: BootedFrogBot;
  let owner: { id: number | string };
  let chatId: string;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
    await clearAndSeed(booted.frogbot, 'empty');

    owner = await booted.frogbot.create({
      collection: usersSlug,
      data: { email, password },
      overrideAccess: true,
    });

    const chat = await booted.frogbot.create({
      collection: chatsSlug,
      data: { agent: agentSlug, user: owner.id } as never,
      overrideAccess: true,
    });

    chatId = String(chat.id);

    for (const [index, id] of [...ids.entries()].reverse()) {
      await booted.frogbot.create({
        collection: messagesSlug,
        data: {
          id,
          chat: chat.id,
          role: index % 2 ? 'assistant' : 'user',
          parts: parts(id),
          createdAt: createdAt(index),
        } as never,
        overrideAccess: true,
      });
    }
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  it('opens on its newest 500 messages, oldest first', async () => {
    const { initialMessages } = await loadChatThread({
      chatId,
      messagesSlug,
      payload: booted.frogbot as unknown as Payload,
      user: { ...owner, collection: usersSlug },
    });

    expect(initialMessages.map(({ id }) => id)).toEqual(ids.slice(-500));
    expect(initialMessages.at(-3)?.parts).toEqual(parts(compactionId));
  });

  it('loads every message in the browser, in the same order', async () => {
    const login = await booted.frogbot.handleRequest(
      new Request(`http://localhost/api/${usersSlug}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      }),
    );

    const { token } = (await login.json()) as { token: string };

    const adapter = createRestChatAdapter({
      apiBase: 'http://localhost/api',
      fetch: (input, init) => booted.frogbot.handleRequest(new Request(input, init)),
      headers: { Authorization: `Bearer ${token}` },
      messagesSlug,
    });

    const { messages } = await adapter.loadMessages(chatId);

    expect(messages.map(({ id }) => id)).toEqual(ids);
  });
});
