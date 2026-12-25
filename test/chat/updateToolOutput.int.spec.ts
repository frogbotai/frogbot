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
  let chatId: number;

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
        toolName: 'lookup',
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

  it('runs an output function on the stored output, so two updates at once both keep their change', async () => {
    const req = await booted.frogbot.createRequest({});
    const update = (key: string) =>
      updateToolOutput({
        req,
        chatId,
        toolCallId: 'call-done',
        toolName: 'lookup',
        output: (current: unknown) => ({ ...(current as object), [key]: true }),
      });

    await expect(Promise.all([update('first'), update('second')])).resolves.toEqual([true, true]);

    expect((await stored()).parts[1]).toMatchObject({
      output: { status: 'queued', first: true, second: true },
    });
  });

  it('returns false for an unknown call, and for a call that did not finish', async () => {
    const req = await booted.frogbot.createRequest({});
    const before = await stored();

    await expect(
      updateToolOutput({ req, chatId, toolCallId: 'call-missing', toolName: 'lookup', output: {} }),
    ).resolves.toBe(false);
    await expect(
      updateToolOutput({ req, chatId, toolCallId: 'call-failed', toolName: 'lookup', output: {} }),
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
      updateToolOutput({
        req,
        chatId,
        toolCallId: 'call-turn',
        toolName: 'lookup',
        output: { status: 'cancelled' },
      }),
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

  it("leaves another tool's call with the same ID alone, and picks the call whose output matches", async () => {
    const req = await booted.frogbot.createRequest({});
    const call = (type: `tool-${string}`, output: unknown) => ({
      type,
      toolCallId: 'call_0',
      state: 'output-available' as const,
      input: {},
      output,
    });

    await booted.frogbot.create({
      collection: messagesSlug,
      data: {
        id: 'assistant-older',
        chat: chatId,
        role: 'assistant',
        version: 0,
        parts: [call('tool-lookup', { runId: 'a' })],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      overrideAccess: true,
    });

    await booted.frogbot.create({
      collection: messagesSlug,
      data: {
        id: 'assistant-newer',
        chat: chatId,
        role: 'assistant',
        version: 0,
        parts: [call('tool-lookup', { runId: 'b' }), call('tool-other', { ok: true })],
        createdAt: '2026-01-02T00:00:00.000Z',
      },
      overrideAccess: true,
    });

    await expect(
      updateToolOutput({ req, chatId, toolCallId: 'call_0', toolName: 'missing', output: {} }),
    ).resolves.toBe(false);
    await expect(
      updateToolOutput({
        req,
        chatId,
        toolCallId: 'call_0',
        toolName: 'lookup',
        matches: (output) => (output as { runId?: string }).runId === 'a',
        output: { runId: 'a', status: 'done' },
      }),
    ).resolves.toBe(true);

    const parts = async (id: string) =>
      (
        (await booted.frogbot.findByID({
          collection: messagesSlug,
          id,
          depth: 0,
          overrideAccess: true,
        })) as unknown as StoredMessage
      ).parts.map((part) => part.output);

    expect(await parts('assistant-older')).toEqual([{ runId: 'a', status: 'done' }]);
    expect(await parts('assistant-newer')).toEqual([{ runId: 'b' }, { ok: true }]);
  });
});
