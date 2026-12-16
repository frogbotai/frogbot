import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { updateToolOutput } from 'frogbot/tools';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { persistTurnMessage } from '../../packages/frogbot/dist/chat/turn/messages.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { agentSlug, chatsSlug, messagesSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type StoredMessage = {
  version?: number | null;
  text?: string | null;
  parts: Array<Record<string, unknown>>;
};

describe('updateToolOutput', () => {
  let booted: BootedFrogBot;
  let chatId: number | string;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'update-tool-output');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'owner@update-tool-output.test', password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    const chat = await booted.frogbot.create({
      collection: chatsSlug,
      data: { user: user.id, agent: agentSlug },
      overrideAccess: true,
    });

    chatId = chat.id;

    await booted.frogbot.create({
      collection: messagesSlug,
      data: {
        id: 'assistant-1',
        chat: chatId,
        role: 'assistant',
        version: 0,
        parts: [
          { type: 'text', text: 'Starting.' },
          {
            type: 'tool-lookup',
            toolCallId: 'call-done',
            state: 'output-available',
            input: { q: 'x' },
            output: { status: 'queued' },
          },
          {
            type: 'tool-lookup',
            toolCallId: 'call-failed',
            state: 'output-error',
            input: { q: 'y' },
            errorText: 'Boom.',
          },
        ],
      },
      overrideAccess: true,
    });
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  function stored(): Promise<StoredMessage> {
    return booted.frogbot.findByID({
      collection: messagesSlug,
      id: 'assistant-1',
      depth: 0,
      overrideAccess: true,
    });
  }

  it("replaces only that call's output and bumps the version", async () => {
    const req = await booted.frogbot.createRequest({});
    const before = await stored();

    await expect(
      updateToolOutput({
        req,
        chatId,
        toolCallId: 'call-done',
        output: { status: 'done', summary: 'Heat pumps' },
      }),
    ).resolves.toBe(true);

    const after = await stored();

    expect(after.parts[1]).toMatchObject({
      toolCallId: 'call-done',
      state: 'output-available',
      input: { q: 'x' },
      output: { status: 'done', summary: 'Heat pumps' },
    });
    expect(after.parts[0]).toEqual(before.parts[0]);
    expect(after.parts[2]).toEqual(before.parts[2]);
    expect(after.version).toBe((before.version ?? 0) + 1);
  });

  it('returns false for an unknown call, and for a call that did not finish', async () => {
    const req = await booted.frogbot.createRequest({});
    const before = await stored();

    await expect(
      updateToolOutput({ req, chatId, toolCallId: 'call-missing', output: {} }),
    ).resolves.toBe(false);
    await expect(
      updateToolOutput({ req, chatId, toolCallId: 'call-failed', output: {} }),
    ).resolves.toBe(false);

    expect(await stored()).toEqual(before);
  });

  it('keeps the new output when the turn that made the call saves its next step', async () => {
    const req = await booted.frogbot.createRequest({});
    const call = {
      type: 'tool-lookup',
      toolCallId: 'call-turn',
      state: 'output-available',
      input: { q: 'z' },
      output: { status: 'queued' },
    };

    await persistTurnMessage({
      req,
      chatId,
      message: { id: 'assistant-2', role: 'assistant', parts: [call] } as never,
    });

    await expect(
      updateToolOutput({ req, chatId, toolCallId: 'call-turn', output: { status: 'cancelled' } }),
    ).resolves.toBe(true);

    await persistTurnMessage({
      req,
      chatId,
      message: {
        id: 'assistant-2',
        role: 'assistant',
        parts: [call, { type: 'text', text: "It's running." }],
      } as never,
    });

    const saved = (await booted.frogbot.findByID({
      collection: messagesSlug,
      id: 'assistant-2',
      depth: 0,
      overrideAccess: true,
    })) as unknown as StoredMessage;

    expect(saved.parts[0]).toMatchObject({ output: { status: 'cancelled' } });
    expect(saved.parts[1]).toMatchObject({ type: 'text', text: "It's running." });
  });
});
