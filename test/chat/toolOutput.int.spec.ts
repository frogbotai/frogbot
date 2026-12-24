import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import { builderAgentSlug, buildGate, messagesSlug, modelPort } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Chunk = { type: string; transient?: boolean; data?: unknown; toolCallId?: string };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

function chunksOf(events: string): Chunk[] {
  return events
    .split('\n')
    .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map((line) => JSON.parse(line.slice('data: '.length)) as Chunk);
}

describe('chat turns: live tool output', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-tool-output');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  afterEach(() => {
    model.reset();
    delete buildGate.hold;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  function build(accept: string, fail = false) {
    model.respond(
      { toolCalls: [{ id: 'call-build', name: 'run_build', input: fail ? { fail } : {} }] },
      { text: 'Done.' },
    );

    return fetch(`${booted.baseUrl}/api/agents/${builderAgentSlug}`, {
      method: 'POST',
      headers: { accept, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Run the build.' }),
    });
  }

  async function storedParts(chatId: unknown) {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId }, role: { equals: 'assistant' } },
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return docs.flatMap((doc) => (doc as unknown as { parts: Chunk[] }).parts);
  }

  it('streams each delta as a transient part while the tool is still running', async () => {
    const gate = deferred();

    buildGate.hold = gate.promise;

    const response = await build('text/event-stream');
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let events = '';

    while (chunksOf(events).filter(({ type }) => type === 'data-tool-output').length < 2) {
      const { value, done } = await reader.read();

      if (done) break;

      events += value;
    }

    expect(chunksOf(events).some(({ type }) => type === 'tool-output-available')).toBe(false);

    gate.resolve();

    for (;;) {
      const { value, done } = await reader.read();

      if (done) break;

      events += value;
    }

    const chunks = chunksOf(events);

    expect(chunks.filter(({ type }) => type === 'data-tool-output')).toEqual([
      {
        type: 'data-tool-output',
        transient: true,
        data: { toolCallId: 'call-build', offset: 0, delta: 'line 1\n' },
      },
      {
        type: 'data-tool-output',
        transient: true,
        data: { toolCallId: 'call-build', offset: 7, delta: 'line 2\n' },
      },
    ]);
    expect(chunks.find(({ type }) => type === 'tool-output-available')).toMatchObject({
      toolCallId: 'call-build',
      output: 'Build passed.\nAll green.',
    });

    const chatId = response.headers.get('x-frogbot-chat-id');
    const parts = await storedParts(chatId);

    expect(parts.map(({ type }) => type)).not.toContain('data-tool-output');
    expect(parts.find(({ type }) => type === 'tool-run_build')).toMatchObject({
      state: 'output-available',
      output: 'Build passed.\nAll green.',
    });

    const toolResult = JSON.stringify(model.requests[1]?.messages.at(-1));

    expect(toolResult).toContain('Build passed.');
    expect(toolResult).toContain('output truncated');
    expect(toolResult).not.toContain('line 1');
  });

  it('keeps an error thrown after output a tool failure', async () => {
    const chunks = chunksOf(await (await build('text/event-stream', true)).text());

    expect(chunks.filter(({ type }) => type === 'data-tool-output')).toHaveLength(2);
    expect(chunks.find(({ type }) => type === 'tool-output-error')).toMatchObject({
      toolCallId: 'call-build',
      errorText: expect.stringContaining('Build failed.'),
    });
  });

  it('answers a JSON request with only the final reply', async () => {
    const response = await build('application/json');
    const body = (await response.json()) as { status: string; text?: string; chatId: unknown };

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ status: 'completed', text: 'Done.' });
    expect((await storedParts(body.chatId)).map(({ type }) => type)).not.toContain(
      'data-tool-output',
    );
  });
});
