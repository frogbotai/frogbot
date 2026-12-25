import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import type { StubChatModel } from '../__helpers/shared/StubChatModel.js';
import { startStubChatModel } from '../__helpers/shared/StubChatModel.js';
import { agentSlug, upstreamPort } from './config.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const credentials = {
  email: 'busy-chat-owner@frogbot.local',
  password: 'frogbot-test-password',
};

type Headers = Record<string, string>;

describe('an API key in a chat its owner keeps busy', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let chatId: number | string;
  let key: Headers;
  let session: Headers;
  let finishTurn: () => Promise<void>;

  beforeAll(async () => {
    model = await startStubChatModel(upstreamPort);
    booted = await bootFrogBot(dirname, 'api-keys-busy-chat');
  });

  afterAll(async () => {
    await booted?.shutdown();
    await model?.close();
  });

  const turns = () => model.titleRequests;

  const send = (headers: Headers, body: Record<string, unknown>) =>
    booted.restClient.post<{ code?: string; hint?: string; messageId: string }>(
      `/api/agents/${agentSlug}`,
      { chatId, ...body },
      { headers },
    );

  beforeEach(async () => {
    model.reset();
    await clearAndSeed(booted.frogbot, 'empty');

    const owner = await booted.frogbot.create({
      collection: 'accounts',
      data: credentials,
      overrideAccess: true,
    });

    const login = await booted.restClient.post<{ token: string }>(
      '/api/accounts/login',
      credentials,
    );

    session = { Authorization: `JWT ${login.body.token}` };

    const mint = await booted.restClient.post<{ token: string }>(
      '/api/credentials/mint',
      { name: 'One model', data: { models: ['test/allowed'] } },
      { headers: session },
    );

    key = { 'x-service-key': mint.body.token };

    const chat = await booted.frogbot.create({
      collection: 'chats',
      data: { agent: agentSlug, user: owner.id, title: 'Busy' },
      overrideAccess: true,
    });

    chatId = chat.id;

    let release!: () => void;

    model.respondTitle({ hold: new Promise<void>((resolve) => (release = resolve)), text: 'One.' });

    const turn = send(session, { prompt: 'From the owner' });

    await vi.waitUntil(() => turns().length === 1);

    finishTurn = async () => {
      release();
      await turn;
    };
  });

  it.each(['queue', 'steer'])(
    'refuses its message with delivery "%s", and takes it once the turn ends',
    async (delivery) => {
      const refused = await send(key, { delivery, prompt: 'From the key' });

      await finishTurn();

      expect(refused.status, JSON.stringify(refused.body)).toBe(409);
      expect(refused.body.code).toBe('turn.in-progress');
      expect(refused.body.hint).not.toContain('delivery');

      const taken = await send(key, { prompt: 'From the key' });

      expect(taken.status, JSON.stringify(taken.body)).toBe(200);
      expect(turns().map((request) => request.model)).toEqual(['blocked', 'allowed']);
    },
  );

  it("can't rewrite or remove a message its owner queued", async () => {
    const queued = await send(session, { prompt: 'From the owner, next' });
    const url = `/api/agents/${agentSlug}/chats/${chatId}/messages/${queued.body.messageId}`;

    const rewritten = await booted.restClient.patch<{ code: string }>(
      url,
      { parts: [{ text: 'From the key', type: 'text' }] },
      { headers: key },
    );

    const removed = await booted.restClient.delete<{ code: string }>(url, { headers: key });

    await finishTurn();
    await vi.waitFor(() => expect(turns()).toHaveLength(2));

    expect([rewritten.status, rewritten.body.code]).toEqual([403, 'turn.forbidden']);
    expect([removed.status, removed.body.code]).toEqual([403, 'turn.forbidden']);
    expect(JSON.stringify(turns()[1].messages)).not.toContain('From the key');
  });
});
