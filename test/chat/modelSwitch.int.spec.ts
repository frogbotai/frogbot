import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import { wildcardAgentSlug } from './config.js';
import {
  approverAgentSlug,
  chatsSlug,
  lookupCalls,
  messagesSlug,
  modelPort,
  questionAgentSlug,
  turnsSlug,
} from './shared.js';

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

  afterEach(() => {
    model.reset();
    lookupCalls.length = 0;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  function post(route: string, body: Record<string, unknown>): Promise<Response> {
    return fetch(`${booted.baseUrl}/api${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function assistantUsage() {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { role: { equals: 'assistant' } },
      depth: 0,
      overrideAccess: true,
    });

    return docs.map(({ usage }) => usage);
  }

  async function send(body: Record<string, unknown>): Promise<string | number> {
    const response = await post(`/agents/${wildcardAgentSlug}`, body);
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

  it('sends no reasoning to a model a steer switches to in the middle of a turn', async () => {
    let release!: () => void;
    const hold = new Promise<void>((done) => (release = done));

    model.respond(
      {
        reasoning: 'Thinker reasoning.',
        toolCalls: [{ id: 'call-lookup', name: 'lookup', input: { topic: 'paint' } }],
        hold,
      },
      { text: 'Steered.' },
    );

    const running = post(`/agents/${questionAgentSlug}`, {
      prompt: 'Look up paint.',
      model: 'test/thinker',
    });

    await vi.waitFor(() => expect(model.requests).toHaveLength(1));

    const [chat] = (
      await booted.frogbot.find({ collection: chatsSlug, depth: 0, overrideAccess: true })
    ).docs;

    const steer = await post(`/agents/${questionAgentSlug}`, {
      chatId: chat.id,
      prompt: 'Keep it short.',
      model: 'test/gpt-4.1-mini',
      delivery: 'steer',
    });

    release();
    await running;

    expect(steer.status).toBe(202);
    expect(model.requests.map((request) => request.model)).toEqual(['thinker', 'gpt-4.1-mini']);
    expect(reasoningSentOn(1)).toEqual([]);
  });

  async function steerToClaude(...replies: Parameters<StubChatModel['respond']>): Promise<void> {
    let release!: () => void;
    const hold = new Promise<void>((done) => (release = done));

    model.respond(
      { toolCalls: [{ id: 'call-read', name: 'read_todos', input: {} }], hold },
      ...replies,
    );

    const running = post(`/agents/${wildcardAgentSlug}`, { prompt: 'Read my todos.', model: gpt });

    await vi.waitFor(() => expect(model.requests).toHaveLength(1));

    const [chat] = (
      await booted.frogbot.find({ collection: chatsSlug, depth: 0, overrideAccess: true })
    ).docs;

    const steer = await post(`/agents/${wildcardAgentSlug}`, {
      chatId: chat.id,
      prompt: 'Think about it.',
      model: claude,
      delivery: 'steer',
    });

    release();

    expect((await running).status).toBe(200);
    expect(steer.status).toBe(202);
  }

  it('keeps Claude’s own step reasoning after a steer switched the turn from GPT', async () => {
    await steerToClaude(
      {
        reasoning: 'Claude plans another read.',
        toolCalls: [{ id: 'call-again', name: 'read_todos', input: {} }],
      },
      { text: 'Steered answer.' },
    );

    expect(model.requests.map((request) => request.model)).toEqual([
      'us.openai.gpt-6.1-sol',
      'us.anthropic.claude-opus-5-5',
      'us.anthropic.claude-opus-5-5',
    ]);
    expect(reasoningSentOn(2)).toEqual(['Claude plans another read.']);
  });

  it('sends GPT no reasoning Claude wrote in a turn a steer switched to Claude', async () => {
    await steerToClaude(
      { reasoning: 'Claude signed thinking.', text: 'Steered answer.' },
      { text: 'Next.' },
    );

    const chatId = (
      await booted.frogbot.find({ collection: chatsSlug, depth: 0, overrideAccess: true })
    ).docs[0].id;

    await send({ chatId, prompt: 'Go on.', model: gpt });

    expect(await assistantUsage()).toMatchObject([{ model: gpt }, {}]);
    expect(await storedReasoning(chatId)).toEqual(['Claude signed thinking.']);
    expect(reasoningSentOn(2)).toEqual([]);
  });

  it('tags reasoning on agent.generate too, so a steer to Claude keeps its own and GPT gets none', async () => {
    let release!: () => void;
    const hold = new Promise<void>((done) => (release = done));

    model.respond(
      { text: 'Hi.' },
      { toolCalls: [{ id: 'call-read', name: 'read_todos', input: {} }], hold },
      {
        reasoning: 'Claude plans another read.',
        toolCalls: [{ id: 'call-again', name: 'read_todos', input: {} }],
      },
      { text: 'Steered answer.' },
      { text: 'Next.' },
    );

    const chatId = await send({ prompt: 'Hello.', model: gpt });
    const req = await booted.frogbot.createRequest({});
    const running = booted.frogbot.agents[wildcardAgentSlug].generate({
      prompt: 'Read my todos.',
      chatId,
      model: gpt,
      req,
    });

    await vi.waitFor(() => expect(model.requests).toHaveLength(2));

    const steer = await post(`/agents/${wildcardAgentSlug}`, {
      chatId,
      prompt: 'Think about it.',
      model: claude,
      delivery: 'steer',
    });

    release();
    await running;

    expect(steer.status).toBe(202);
    expect(model.requests.map((request) => request.model)).toEqual([
      'us.openai.gpt-6.1-sol',
      'us.openai.gpt-6.1-sol',
      'us.anthropic.claude-opus-5-5',
      'us.anthropic.claude-opus-5-5',
    ]);
    expect(reasoningSentOn(3)).toEqual(['Claude plans another read.']);

    await send({ chatId, prompt: 'Go on.', model: gpt });

    expect(await storedReasoning(chatId)).toEqual(['Claude plans another read.']);
    expect(reasoningSentOn(4)).toEqual([]);
  });

  it('retries a "too long" step without the reasoning a steer’s earlier model wrote', async () => {
    let release!: () => void;
    const hold = new Promise<void>((done) => (release = done));

    model.respond(
      { text: 'Hi.' },
      {
        reasoning: 'Claude signed thinking.',
        toolCalls: [{ id: 'call-read', name: 'read_todos', input: {} }],
        hold,
      },
      {
        error: {
          status: 400,
          body: { error: { code: 'context_length_exceeded', message: 'Too long.' } },
        },
      },
      { text: 'Steered answer.' },
    );

    const chatId = await send({ prompt: 'Hello.', model: claude });
    const running = post(`/agents/${wildcardAgentSlug}`, {
      chatId,
      prompt: 'Read my todos.',
      model: claude,
    });

    await vi.waitFor(() => expect(model.requests).toHaveLength(2));

    const steer = await post(`/agents/${wildcardAgentSlug}`, {
      chatId,
      prompt: 'Answer now.',
      model: gpt,
      delivery: 'steer',
    });

    release();

    expect((await running).status).toBe(200);
    expect(steer.status).toBe(202);
    expect(model.summaryRequests).toHaveLength(1);
    expect(model.requests.map((request) => request.model)).toEqual([
      'us.anthropic.claude-opus-5-5',
      'us.anthropic.claude-opus-5-5',
      'us.openai.gpt-6.1-sol',
      'us.openai.gpt-6.1-sol',
    ]);
    expect(reasoningSentOn(2)).toEqual([]);
    expect(reasoningSentOn(3)).toEqual([]);
  });

  it('keeps a paused step’s reasoning and counts its usage once after an approval', async () => {
    model.respond(
      {
        reasoning: 'Plan the close.',
        toolCalls: [{ id: 'call-close', name: 'close_ticket', input: { ticket: 'T-1' } }],
      },
      { text: 'Closed it.' },
    );

    const paused = (await (
      await post(`/agents/${approverAgentSlug}`, { prompt: 'Close T-1.' })
    ).json()) as { chatId: string; status: string };

    expect(paused.status).toBe('awaiting-input');
    expect(await assistantUsage()).toMatchObject([{ inputTokens: 3, outputTokens: 2 }]);

    const done = (await (
      await post(`/agents/${approverAgentSlug}/chats/${paused.chatId}/settle`, {
        toolCallId: 'call-close',
        approved: true,
      })
    ).json()) as { status: string };

    expect(done.status).toBe('completed');

    await vi.waitFor(async () =>
      expect(await assistantUsage()).toMatchObject([
        { inputTokens: 6, outputTokens: 4, totalTokens: 10 },
      ]),
    );

    expect(reasoningSentOn(1)).toEqual(['Plan the close.']);
  });
});
