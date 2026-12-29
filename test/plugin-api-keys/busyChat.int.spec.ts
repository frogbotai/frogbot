import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import type { StubChatModel, StubChatResponse } from '../__helpers/shared/StubChatModel.js';
import { startStubChatModel } from '../__helpers/shared/StubChatModel.js';
import { toolAgentSlug, upstreamPort } from './config.js';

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

  beforeAll(async () => {
    model = await startStubChatModel(upstreamPort);
    booted = await bootFrogBot(dirname, 'api-keys-busy-chat');
  });

  afterAll(async () => {
    await booted?.shutdown();
    await model?.close();
  });

  const send = (headers: Headers, body: Record<string, unknown>) =>
    booted.restClient.post<{ code?: string; hint?: string; messageId: string }>(
      `/api/agents/${toolAgentSlug}`,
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
      data: { agent: toolAgentSlug, user: owner.id, title: 'Busy' },
      overrideAccess: true,
    });

    chatId = chat.id;
  });

  async function startTurn(headers: Headers, reply: StubChatResponse) {
    let release!: () => void;

    model.respond({ ...reply, hold: new Promise<void>((resolve) => (release = resolve)) });

    const turn = send(headers, { prompt: 'First' });

    await vi.waitUntil(() => model.requests.length === 1);

    return async () => {
      release();

      return turn;
    };
  }

  it.each(['queue', 'steer'])(
    'refuses its message with delivery "%s", and takes it once the turn ends',
    async (delivery) => {
      const finishTurn = await startTurn(session, { text: 'One.' });
      const refused = await send(key, { delivery, prompt: 'From the key' });

      await finishTurn();

      expect(refused.status, JSON.stringify(refused.body)).toBe(409);
      expect(refused.body.code).toBe('turn.in-progress');
      expect(refused.body.hint).not.toContain('delivery');

      const taken = await send(key, { prompt: 'From the key' });

      expect(taken.status, JSON.stringify(taken.body)).toBe(200);
      expect(model.requests.map((request) => request.model)).toEqual(['blocked', 'allowed']);
    },
  );

  it.each([
    ['the chat', (id: string) => `/api/agents/${toolAgentSlug}/chats/${chatId}/messages/${id}`],
    ['the messages collection', (id: string) => `/api/messages/${id}`],
  ])("can't rewrite or remove a message its owner queued, through %s", async (_name, urlOf) => {
    const finishTurn = await startTurn(session, { text: 'One.' });
    const queued = await send(session, { prompt: 'From the owner, next' });
    const url = urlOf(queued.body.messageId);

    const rewritten = await booted.restClient.patch(
      url,
      { parts: [{ text: 'From the key', type: 'text' }] },
      { headers: key },
    );

    const removed = await booted.restClient.delete(url, { headers: key });

    await finishTurn();
    await vi.waitFor(() => expect(model.requests).toHaveLength(2));

    expect([rewritten.status, removed.status]).toEqual([403, 403]);
    expect(JSON.stringify(model.requests[1].messages)).toContain('From the owner, next');
    expect(JSON.stringify(model.requests[1].messages)).not.toContain('From the key');
  });

  it("keeps its owner's steer out of the turn it started, and runs it next as the owner", async () => {
    const finishTurn = await startTurn(key, {
      toolCalls: [{ id: 'call-1', input: { topic: 'paint' }, name: 'lookup' }],
    });

    const steered = await send(session, {
      delivery: 'steer',
      model: 'test/blocked',
      prompt: 'From the owner',
    });

    const finished = await finishTurn();

    await vi.waitFor(() => expect(model.requests).toHaveLength(3));

    expect(steered.status, JSON.stringify(steered.body)).toBe(202);
    expect(finished.status, JSON.stringify(finished.body)).toBe(200);
    expect(model.requests.map((request) => request.model)).toEqual([
      'allowed',
      'allowed',
      'blocked',
    ]);
    expect(JSON.stringify(model.requests[1].messages)).not.toContain('From the owner');
    expect(JSON.stringify(model.requests[2].messages)).toContain('From the owner');
  });
});
