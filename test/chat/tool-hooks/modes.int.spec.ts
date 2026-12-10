import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { AgentInstance } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../../__helpers/shared/StubChatModel';
import { chatsSlug, messagesSlug, modelPort, usersSlug } from '../shared.js';
import { control, hookedAgentSlug, modeLog, resetHooks, toolRuns, turnLog } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type AgentJSON = {
  status: string;
  chatId: number | string;
  code?: string;
  pending?: Array<{ toolCallId: string; toolName: string; approval?: Record<string, unknown> }>;
};

type StoredMessage = {
  id: string;
  role: string;
  mode?: string | null;
  parts: Array<Record<string, unknown> & { toolCallId?: string; approval?: object }>;
};

const call = (name: string, ticket = 't-1', id = `call-${name}`) => ({
  id,
  name,
  input: { ticket },
});

describe('chat mode and chat grants', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-tool-hooks-modes');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  afterEach(() => {
    model.reset();
    resetHooks();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function post(route: string, body: unknown) {
    const response = await fetch(`${booted.baseUrl}/api${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    return { status: response.status, body: (await response.json()) as AgentJSON };
  }

  function start(body: Record<string, unknown> = {}) {
    return post(`/agents/${hookedAgentSlug}`, { prompt: 'Handle t-1.', ...body });
  }

  function settle(chatId: number | string, body: Record<string, unknown>) {
    return post(`/agents/${hookedAgentSlug}/chats/${chatId}/settle`, body);
  }

  async function messages(chatId: number | string) {
    const { docs } = (await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      sort: ['createdAt', 'id'],
      pagination: false,
      depth: 0,
      overrideAccess: true,
    })) as { docs: StoredMessage[] };

    return docs;
  }

  async function approveInChat(
    chatId: number | string,
    toolCallId: string,
    extra: Record<string, unknown> = {},
  ) {
    const assistant = (await messages(chatId)).filter(({ role }) => role === 'assistant').at(-1)!;
    const parts = assistant.parts.map((part) =>
      part.toolCallId === toolCallId
        ? { ...part, state: 'approval-responded', approval: { ...part.approval, approved: true } }
        : part,
    );

    return post(`/agents/${hookedAgentSlug}`, {
      chatId,
      messages: [{ ...assistant, parts }],
      ...extra,
    });
  }

  async function grants(chatId: number | string) {
    const chat = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id: chatId,
      depth: 0,
      overrideAccess: true,
    })) as { toolGrants?: unknown };

    return chat.toolGrants ?? null;
  }

  it('passes the message mode to access, approval, execute and every hook', async () => {
    const seen: Array<string | undefined> = [];

    control.before = ({ mode }) => {
      seen.push(mode);
    };

    control.after = ({ mode }) => {
      seen.push(mode);
    };

    model.respond({ toolCalls: [call('lookup')] }, { text: 'Open.' });

    const { body } = await start({ mode: 'plan' });

    expect(body.status).toBe('completed');
    expect(toolRuns).toEqual([expect.objectContaining({ tool: 'lookup', mode: 'plan' })]);
    expect(modeLog).toEqual([
      { at: 'access', mode: 'plan', chat: { id: body.chatId } },
      { at: 'approval', mode: 'plan', chat: { id: body.chatId } },
    ]);
    expect(seen).toEqual(['plan', 'plan']);

    await vi.waitFor(() => expect(turnLog).toHaveLength(2));

    expect(turnLog.map(({ mode }) => mode)).toEqual(['plan', 'plan']);
    expect((await messages(body.chatId)).find(({ role }) => role === 'user')?.mode).toBe('plan');
  });

  it('passes the mode to afterTurn when a denial ends the turn', async () => {
    model.respond({
      toolCalls: [{ id: 'call-1', name: 'close_ticket', input: { ticket: 't-1' } }],
    });

    const paused = await start({ mode: 'plan' });

    await settle(paused.body.chatId, { toolCallId: 'call-1', approved: false });

    await vi.waitFor(() => expect(turnLog).toHaveLength(2));

    expect(turnLog).toEqual([
      expect.objectContaining({ hook: 'beforeTurn', mode: 'plan' }),
      expect.objectContaining({ hook: 'afterTurn', outcome: 'stopped', mode: 'plan' }),
    ]);
  });

  it('lists ai.chat.modes in the agent manifest', async () => {
    const response = await fetch(`${booted.baseUrl}/api/agents`);

    await expect(response.json()).resolves.toMatchObject({
      modes: [
        { value: 'plan', label: 'Plan' },
        { value: 'build', label: 'Build', icon: 'bolt' },
      ],
    });
  });

  it('uses the newest message mode, and no mode when a message has none', async () => {
    model.respond({ toolCalls: [call('lookup')] }, { text: 'Open.' });

    const first = await start({ mode: 'plan' });

    for (const mode of ['build', undefined]) {
      model.respond({ toolCalls: [call('lookup')] }, { text: 'Open.' });

      await start({ chatId: first.body.chatId, prompt: 'Again', ...(mode ? { mode } : {}) });
    }

    expect(toolRuns.map(({ mode }) => mode)).toEqual(['plan', 'build', undefined]);
  });

  it('refuses a mode outside ai.chat.modes on the chat request and on settle', async () => {
    const refused = await start({ mode: 'yolo' });

    expect([refused.status, refused.body.code]).toEqual([400, 'request.invalid']);

    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start({ mode: 'plan' });
    const settled = await settle(paused.body.chatId, {
      toolCallId: 'call-close_ticket',
      approved: true,
      mode: 'yolo',
    });

    expect([settled.status, settled.body.code]).toEqual([400, 'request.invalid']);
    expect(toolRuns).toEqual([]);
  });

  it('switches mode with an approval on settle, for the continuation and the chat', async () => {
    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start({ mode: 'plan' });

    model.respond({ toolCalls: [call('lookup', 't-2')] }, { text: 'Done.' });

    await expect(
      settle(paused.body.chatId, {
        toolCallId: 'call-close_ticket',
        approved: true,
        mode: 'build',
      }),
    ).resolves.toMatchObject({ status: 200, body: { status: 'completed' } });

    expect(toolRuns.map(({ tool, mode }) => [tool, mode])).toEqual([
      ['close_ticket', 'build'],
      ['lookup', 'build'],
    ]);
    expect((await messages(paused.body.chatId)).find(({ role }) => role === 'user')?.mode).toBe(
      'build',
    );
  });

  it('runs the input saved when the call asked after an approval switches mode', async () => {
    control.before = ({ input, mode }) =>
      mode === 'plan' ? { ticket: (input as { ticket: string }).ticket.toUpperCase() } : undefined;

    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start({ mode: 'plan' });

    model.respond({ text: 'Closed.' });

    await expect(
      settle(paused.body.chatId, {
        toolCallId: 'call-close_ticket',
        approved: true,
        mode: 'build',
      }),
    ).resolves.toMatchObject({ status: 200, body: { status: 'completed' } });
    expect(toolRuns).toEqual([
      expect.objectContaining({ tool: 'close_ticket', input: { ticket: 'T-1' }, mode: 'build' }),
    ]);

    model.respond({ text: 'Anything else?' });

    await expect(
      start({ chatId: paused.body.chatId, prompt: 'Thanks', mode: 'build' }),
    ).resolves.toMatchObject({ status: 200, body: { status: 'completed' } });
  });

  it('runs the saved input when the chat request approves and switches mode', async () => {
    control.before = ({ input, mode }) =>
      mode === 'plan' ? { ticket: (input as { ticket: string }).ticket.toUpperCase() } : undefined;

    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start({ mode: 'plan' });

    model.respond({ text: 'Closed.' });

    await expect(
      approveInChat(paused.body.chatId, 'call-close_ticket', { mode: 'build' }),
    ).resolves.toMatchObject({ status: 200, body: { status: 'completed' } });
    expect(toolRuns).toEqual([
      expect.objectContaining({ tool: 'close_ticket', input: { ticket: 'T-1' }, mode: 'build' }),
    ]);
  });

  it('keeps the chat mode when server code adds a message without one', async () => {
    model.respond({ toolCalls: [call('lookup')] }, { text: 'Open.' });

    const first = await start({ mode: 'plan' });

    model.respond({ toolCalls: [call('lookup', 't-2')] }, { text: 'Open.' });

    await (booted.frogbot.agents as Record<string, AgentInstance>)[hookedAgentSlug].generate({
      chatId: first.body.chatId,
      prompt: 'Look up t-2',
      overrideAccess: true,
    });

    expect(toolRuns.map(({ mode }) => mode)).toEqual(['plan', 'plan']);
    expect(
      (await messages(first.body.chatId))
        .filter(({ role }) => role === 'user')
        .map(({ mode }) => mode),
    ).toEqual(['plan', 'plan']);
  });

  it('switches mode with an approval sent in the chat request', async () => {
    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start({ mode: 'plan' });

    model.respond({ text: 'Done.' });

    await expect(
      approveInChat(paused.body.chatId, 'call-close_ticket', { mode: 'build' }),
    ).resolves.toMatchObject({ status: 200, body: { status: 'completed' } });
    expect(toolRuns.map(({ mode }) => mode)).toEqual(['build']);
  });

  it('settles and grants nothing when the chat request refuses one chat scope', async () => {
    model.respond({ toolCalls: [call('close_ticket'), call('delete_ticket')] });

    const paused = await start();
    const assistant = (await messages(paused.body.chatId)).find(
      ({ role }) => role === 'assistant',
    )!;

    const answered = await post(`/agents/${hookedAgentSlug}`, {
      chatId: paused.body.chatId,
      approvalScopes: { 'call-close_ticket': 'chat', 'call-delete_ticket': 'chat' },
      messages: [
        {
          ...assistant,
          parts: assistant.parts.map((part) =>
            part.toolCallId
              ? {
                  ...part,
                  state: 'approval-responded',
                  approval: { ...part.approval, approved: true },
                }
              : part,
          ),
        },
      ],
    });

    expect([answered.status, answered.body.code]).toEqual([400, 'request.invalid']);
    await expect(grants(paused.body.chatId)).resolves.toBeNull();

    const pending = (await fetch(
      `${booted.baseUrl}/api/agents/${hookedAgentSlug}/chats/${paused.body.chatId}/pending`,
    ).then((response) => response.json())) as { pending: Array<{ toolCallId: string }> };

    expect(pending.pending.map(({ toolCallId }) => toolCallId).sort()).toEqual([
      'call-close_ticket',
      'call-delete_ticket',
    ]);
  });

  it('keeps every grant when several are approved at once, and on a retried answer', async () => {
    const tickets = Array.from({ length: 6 }, (_, index) => `t-${index}`);

    model.respond({
      toolCalls: [
        ...tickets.map((ticket) => call('close_ticket', ticket, `call-${ticket}`)),
        { id: 'call-count', name: 'count', input: { n: '2' } },
      ],
    });

    const paused = await start();

    model.respond({ text: 'Done.' });

    const ids = [...tickets.map((ticket) => `call-${ticket}`), 'call-count'];
    const answer = (toolCallId: string) =>
      settle(paused.body.chatId, { toolCallId, approved: true, scope: 'chat' });

    const answers = await Promise.all(ids.map(answer));
    const conflicts = ids.filter((_, index) => answers[index].status === 409);

    await Promise.all(conflicts.map(answer));

    const stored = (await grants(paused.body.chatId)) as Array<{ tool: string }>;

    expect(stored.map(({ tool }) => tool).sort()).toEqual(['close_ticket', 'count']);
  });

  it('never turns an answer given once into a chat grant on a retry', async () => {
    model.respond({
      toolCalls: [call('close_ticket', 'ka', 'call-a'), call('close_ticket', 'kb', 'call-b')],
    });

    const paused = await start();

    await settle(paused.body.chatId, { toolCallId: 'call-a', approved: true });

    const retried = await settle(paused.body.chatId, {
      toolCallId: 'call-a',
      approved: true,
      scope: 'chat',
    });

    expect(retried.status).toBe(409);
    await expect(grants(paused.body.chatId)).resolves.toBeNull();
  });

  it("allows a tool's own ask for the chat through the chat request", async () => {
    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start();

    expect(paused.body.pending?.[0]?.approval).toEqual({ grant: { tool: 'close_ticket' } });

    model.respond({ text: 'Closed.' });

    await approveInChat(paused.body.chatId, 'call-close_ticket', {
      approvalScopes: { 'call-close_ticket': 'chat' },
    });

    model.respond(
      { toolCalls: [call('close_ticket', 't-9', 'call-next')] },
      { text: 'Closed again.' },
    );

    await expect(start({ chatId: paused.body.chatId, prompt: 'Close t-9' })).resolves.toMatchObject(
      { body: { status: 'completed' } },
    );
    expect(toolRuns.map(({ input }) => input)).toEqual([{ ticket: 't-1' }, { ticket: 't-9' }]);
  });

  it('never offers or settles required, and a grant never beats a hook that blocks', async () => {
    model.respond({ toolCalls: [call('delete_ticket')] });

    const required = await start();

    expect(required.body.pending?.[0]?.approval).toEqual({});

    const refused = await settle(required.body.chatId, {
      toolCallId: 'call-delete_ticket',
      approved: true,
      scope: 'chat',
    });

    expect([refused.status, refused.body.code]).toEqual([400, 'request.invalid']);
    await expect(grants(required.body.chatId)).resolves.toBeNull();

    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start();

    model.respond({ text: 'Closed.' });

    await settle(paused.body.chatId, {
      toolCallId: 'call-close_ticket',
      approved: true,
      scope: 'chat',
    });

    control.before = () => {
      throw new Error('Closing is off.');
    };

    model.respond(
      { toolCalls: [call('close_ticket', 't-1', 'call-blocked')] },
      { text: 'Blocked.' },
    );

    await start({ chatId: paused.body.chatId, prompt: 'Again' });

    expect(toolRuns).toHaveLength(1);
  });

  it('keeps grants out of reach of the chat owner', async () => {
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'grants@frogbot.local', password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    const chat = await booted.frogbot.create({
      collection: chatsSlug,
      data: { user: user.id, agent: hookedAgentSlug },
      overrideAccess: true,
    });

    const forged = { toolGrants: [{ tool: 'delete_ticket' }] };

    await booted.frogbot.update({
      collection: chatsSlug,
      id: chat.id,
      data: { title: 'Mine', ...forged },
      user,
      overrideAccess: false,
    });

    await expect(grants(chat.id)).resolves.toBeNull();
  });
});
