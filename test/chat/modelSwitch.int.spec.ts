import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import { wildcardAgentSlug } from './config.js';
import { messagesSlug, modelPort, turnsSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const claude = 'test/us.anthropic.claude-opus-5-5';
const gpt = 'test/us.openai.gpt-6.1-sol';

type StoredMessage = { role: string; parts: Array<{ type: string; text?: string }> };

describe('switching a chat between model families after a thinking turn', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-model-switch');
  });

  beforeEach(async () => {
    for (const collection of [turnsSlug, messagesSlug] as const) {
      await booted.frogbot.delete({ collection, where: {}, overrideAccess: true });
    }

    await clearAndSeed(booted.frogbot, 'empty');
  });

  afterEach(() => model.reset());

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function send(body: Record<string, unknown>): Promise<string | number> {
    const response = await fetch(`${booted.baseUrl}/api/agents/${wildcardAgentSlug}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    const json = (await response.json()) as { chatId: string | number; detail?: string };

    expect(response.status, json.detail).toBe(200);

    return json.chatId;
  }

  async function storedReasoning(chatId: string | number): Promise<string[]> {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return (docs as unknown as StoredMessage[]).flatMap(({ parts }) =>
      parts.flatMap(({ type, text }) => (type === 'reasoning' ? [text ?? ''] : [])),
    );
  }

  function reasoningSentOn(request: number): string[] {
    return model.requests[request].messages.flatMap(({ role, reasoning_content }) =>
      role === 'assistant' && reasoning_content ? [reasoning_content] : [],
    );
  }

  it('sends GPT no Claude reasoning, keeps it stored, and sends it to Claude again', async () => {
    model.respond(
      { reasoning: 'Checking 17 × 23.', text: 'No, 391 is 17 × 23.' },
      { text: '391' },
      { text: 'Because 17 × 23 = 391.' },
    );

    const chatId = await send({ prompt: 'Think carefully: is 391 prime?', model: claude });

    await send({ chatId, prompt: 'Repeat the number only.', model: gpt });

    expect(model.requests.map((request) => request.model)).toEqual([
      'us.anthropic.claude-opus-5-5',
      'us.openai.gpt-6.1-sol',
    ]);
    expect(reasoningSentOn(1)).toEqual([]);
    expect(await storedReasoning(chatId)).toEqual(['Checking 17 × 23.']);

    await send({ chatId, prompt: 'Why?', model: claude });

    expect(reasoningSentOn(2)).toEqual(['Checking 17 × 23.']);
  });
});
