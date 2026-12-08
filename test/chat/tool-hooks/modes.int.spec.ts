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

  const askWithKey = (key?: string) => {
    control.decide = ({ tool }) =>
      tool.slug === 'note' ? { decision: 'ask', ...(key ? { grantKey: key } : {}) } : undefined;
  };

  it('passes the message mode to access, approval, execute and every hook', async () => {
    const seen: Array<string | undefined> = [];

    control.decide = ({ mode }) => {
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

  it('offers a hook ask a mode switch, without a chat grant, and the approval carries it', async () => {
    control.decide = ({ tool, mode }) =>
      tool.slug === 'note' && mode === 'plan'
        ? { decision: 'ask', reason: 'Start building?', switchMode: 'build' }
        : undefined;

    control.decideLater = ({ tool }) =>
      tool.slug === 'note' ? { decision: 'ask', switchMode: 'build' } : undefined;

    model.respond({ toolCalls: [call('note')] });

    const paused = await start({ mode: 'plan' });

    expect(paused.body.pending?.[0]?.approval).toEqual({
      reason: 'Start building?',
      switchMode: 'build',
    });

    const refused = await settle(paused.body.chatId, {
      toolCallId: 'call-note',
      approved: true,
      scope: 'chat',
    });

    expect([refused.status, refused.body.code]).toEqual([400, 'request.invalid']);

    model.respond({ toolCalls: [call('lookup', 't-2')] }, { text: 'Building.' });

    await expect(
      settle(paused.body.chatId, { toolCallId: 'call-note', approved: true, mode: 'build' }),
    ).resolves.toMatchObject({ status: 200, body: { status: 'completed' } });

    expect(toolRuns.map(({ tool, mode }) => [tool, mode])).toEqual([
      ['note', 'build'],
      ['lookup', 'build'],
    ]);
    await expect(grants(paused.body.chatId)).resolves.toBeNull();
  });

  it('does not let an earlier chat grant settle a call that offers a mode switch', async () => {
    control.decide = ({ tool }) => (tool.slug === 'note' ? { decision: 'ask' } : undefined);
    model.respond({ toolCalls: [call('note')] });

    const first = await start({ mode: 'plan' });

    model.respond({ text: 'Noted.' });
    await settle(first.body.chatId, { toolCallId: 'call-note', approved: true, scope: 'chat' });

    await expect(grants(first.body.chatId)).resolves.toEqual([{ tool: 'note' }]);

    control.decide = ({ tool, mode }) =>
      tool.slug === 'note' && mode === 'plan'
        ? { decision: 'ask', reason: 'Start building?', switchMode: 'build' }
        : undefined;

    toolRuns.length = 0;
    model.respond({ toolCalls: [call('note', 't-2', 'call-switch')] }, { text: 'Done.' });

    const second = await start({ chatId: first.body.chatId, prompt: 'Plan done?', mode: 'plan' });

    expect(toolRuns.map(({ tool, mode }) => [tool, mode])).toEqual([]);
    expect(second.body.status).toBe('awaiting-input');
    expect(second.body.pending?.[0]?.approval).toMatchObject({ switchMode: 'build' });
  });

  it('drops a mode switch outside ai.chat.modes, so the call can still be approved', async () => {
    control.decide = ({ tool }) =>
      tool.slug === 'note' ? { decision: 'ask', switchMode: 'nope' } : undefined;

    model.respond({ toolCalls: [call('note')] });

    const paused = await start({ mode: 'plan' });

    expect(paused.body.pending?.[0]?.approval).toEqual({ grant: { tool: 'note' } });

    model.respond({ text: 'Noted.' });

    await expect(
      settle(paused.body.chatId, { toolCallId: 'call-note', approved: true }),
    ).resolves.toMatchObject({ status: 200, body: { status: 'completed' } });
    expect(toolRuns.map(({ tool, mode }) => [tool, mode])).toEqual([['note', 'plan']]);
  });

  it('offers no mode switch when asking hooks disagree, or on allow', async () => {
    control.decide = ({ tool }) =>
      tool.slug === 'note' ? { decision: 'ask', switchMode: 'build' } : undefined;

    control.decideLater = ({ tool }) =>
      tool.slug === 'note' ? { decision: 'ask', switchMode: 'plan' } : undefined;

    model.respond({ toolCalls: [call('note')] });

    const split = await start({ mode: 'plan' });

    expect(split.body.pending?.[0]?.approval).toEqual({ grant: { tool: 'note' } });

    control.decide = ({ tool }) =>
      tool.slug === 'close_ticket' ? { decision: 'allow', switchMode: 'build' } : undefined;

    control.decideLater = undefined;
    model.respond({ toolCalls: [call('close_ticket')] }, { text: 'Closed.' });

    await expect(start({ mode: 'plan' })).resolves.toMatchObject({
      body: { status: 'completed' },
    });
    expect(toolRuns.map(({ tool, mode }) => [tool, mode])).toEqual([['close_ticket', 'plan']]);
  });

  it('runs an approved call whose transform reads mode after the approval switches mode', async () => {
    control.upperCaseIn = 'build';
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
      expect.objectContaining({ tool: 'close_ticket', input: { ticket: 't-1' }, mode: 'build' }),
    ]);

    model.respond({ text: 'Anything else?' });

    await expect(
      start({ chatId: paused.body.chatId, prompt: 'Thanks', mode: 'build' }),
    ).resolves.toMatchObject({ status: 200, body: { status: 'completed' } });
  });

  it('accepts an approval in the chat request when the transform acted in the old mode', async () => {
    control.upperCaseIn = 'plan';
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

  it('allows a hook ask for the chat, keyed by its grantKey', async () => {
    askWithKey('t-1');
    model.respond({ toolCalls: [call('note')] });

    const paused = await start();

    expect(paused.body.pending?.[0]?.approval).toEqual({
      grant: { tool: 'note', key: '["t-1"]' },
    });

    model.respond({ text: 'Noted.' });

    await settle(paused.body.chatId, { toolCallId: 'call-note', approved: true, scope: 'chat' });

    await expect(grants(paused.body.chatId)).resolves.toEqual([{ tool: 'note', key: '["t-1"]' }]);

    model.respond({ toolCalls: [call('note', 't-1', 'call-again')] }, { text: 'Noted again.' });

    await expect(start({ chatId: paused.body.chatId, prompt: 'Again' })).resolves.toMatchObject({
      body: { status: 'completed' },
    });

    askWithKey('t-2');
    model.respond({ toolCalls: [call('note', 't-2', 'call-other')] });

    await expect(start({ chatId: paused.body.chatId, prompt: 'Another' })).resolves.toMatchObject({
      body: { status: 'awaiting-input' },
    });

    askWithKey('t-1');
    model.respond({ toolCalls: [call('note')] });

    await expect(start()).resolves.toMatchObject({ body: { status: 'awaiting-input' } });
    expect(toolRuns.map(({ tool }) => tool)).toEqual(['note', 'note']);
  });

  it('never lets one hook key match a grant saved for several asking hooks', async () => {
    control.decide = ({ tool, input }) =>
      tool.slug === 'note'
        ? { decision: 'ask', grantKey: (input as { ticket: string }).ticket }
        : undefined;

    control.decideLater = ({ tool, input }) =>
      tool.slug === 'note' && (input as { ticket: string }).ticket === '/tmp'
        ? { decision: 'ask' }
        : undefined;

    model.respond({ toolCalls: [call('note', '/tmp')] });

    const paused = await start();

    model.respond({ text: 'Noted.' });
    await settle(paused.body.chatId, { toolCallId: 'call-note', approved: true, scope: 'chat' });
    model.respond({ toolCalls: [call('note', '["/tmp",null]', 'call-forged')] });

    await expect(start({ chatId: paused.body.chatId, prompt: 'Again' })).resolves.toMatchObject({
      body: { status: 'awaiting-input' },
    });
    expect(toolRuns.map(({ input }) => input)).toEqual([{ ticket: '/tmp' }]);
  });

  it('never lets a grant for one hook key cover two hooks asking with its parts', async () => {
    askWithKey('["a","b"]');
    model.respond({ toolCalls: [call('note')] });

    const paused = await start();

    model.respond({ text: 'Noted.' });
    await settle(paused.body.chatId, { toolCallId: 'call-note', approved: true, scope: 'chat' });
    askWithKey('a');

    control.decideLater = ({ tool }) =>
      tool.slug === 'note' ? { decision: 'ask', grantKey: 'b' } : undefined;

    model.respond({ toolCalls: [call('note', 't-1', 'call-two-hooks')] });

    await expect(start({ chatId: paused.body.chatId, prompt: 'Again' })).resolves.toMatchObject({
      body: { status: 'awaiting-input' },
    });
    expect(toolRuns).toHaveLength(1);
  });

  it('settles and grants nothing when the chat request refuses one chat scope', async () => {
    askWithKey('t-1');
    model.respond({ toolCalls: [call('note'), call('delete_ticket')] });

    const paused = await start();
    const assistant = (await messages(paused.body.chatId)).find(
      ({ role }) => role === 'assistant',
    )!;

    const answered = await post(`/agents/${hookedAgentSlug}`, {
      chatId: paused.body.chatId,
      approvalScopes: { 'call-note': 'chat', 'call-delete_ticket': 'chat' },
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
      'call-delete_ticket',
      'call-note',
    ]);
  });

  it('keeps every grant when several are approved at once, and on a retried answer', async () => {
    control.decide = ({ tool, input }) =>
      tool.slug === 'note'
        ? { decision: 'ask', grantKey: (input as { ticket: string }).ticket }
        : undefined;

    const keys = Array.from({ length: 12 }, (_, index) => `k${index}`);

    model.respond({ toolCalls: keys.map((key) => call('note', key, `call-${key}`)) });

    const paused = await start();

    model.respond({ text: 'Done.' });

    const answer = (key: string) =>
      settle(paused.body.chatId, { toolCallId: `call-${key}`, approved: true, scope: 'chat' });

    const answers = await Promise.all(keys.map(answer));
    const conflicts = keys.filter((_, index) => answers[index].status === 409);

    await Promise.all(conflicts.map(answer));

    const stored = (await grants(paused.body.chatId)) as Array<{ key: string }>;

    expect(stored.map(({ key }) => key).sort()).toEqual(
      keys.map((key) => JSON.stringify([key])).sort(),
    );
  });

  it('never turns an answer given once into a chat grant on a retry', async () => {
    control.decide = ({ tool, input }) =>
      tool.slug === 'note'
        ? { decision: 'ask', grantKey: (input as { ticket: string }).ticket }
        : undefined;

    model.respond({ toolCalls: [call('note', 'ka', 'call-a'), call('note', 'kb', 'call-b')] });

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

  it('never offers or settles required, and a grant never beats deny', async () => {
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

    askWithKey();
    model.respond({ toolCalls: [call('note')] });

    const paused = await start();

    model.respond({ text: 'Noted.' });

    await settle(paused.body.chatId, { toolCallId: 'call-note', approved: true, scope: 'chat' });

    control.decideLater = () => ({ decision: 'deny', reason: 'Notes are closed.' });
    model.respond({ toolCalls: [call('note', 't-1', 'call-denied')] }, { text: 'Blocked.' });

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
