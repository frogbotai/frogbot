import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { AgentInstance } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../../__helpers/shared/StubChatModel';
import { messagesSlug, modelPort } from '../shared.js';
import { control, hookedAgentSlug, hookLog, resetHooks, toolRuns, turnLog } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const NOT_APPROVABLE =
  "Not run: this tool needs a person's approval, and nobody can approve it in this run.";

type AgentJSON = {
  status: string;
  chatId: number | string;
  text?: string;
  pending?: Array<{ toolCallId: string; toolName: string; input?: unknown; approval?: unknown }>;
};

type StoredMessage = {
  id: string;
  role: string;
  parts: Array<{
    toolCallId?: string;
    state?: string;
    input?: unknown;
    output?: unknown;
    approval?: object;
  }>;
};

const questionInput = {
  questions: [
    {
      header: 'Color',
      question: 'Which color should I use?',
      options: [{ label: 'Red' }, { label: 'Blue' }],
    },
  ],
};

const call = (name: string, ticket = 't-1', id = `call-${name}`) => ({
  id,
  name,
  input: { ticket },
});

describe('tool and turn hooks', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-tool-hooks');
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

  function settle(chatId: number | string, toolCallId: string, approved = true) {
    return post(`/agents/${hookedAgentSlug}/chats/${chatId}/settle`, { toolCallId, approved });
  }

  async function stored(chatId: number | string) {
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

  async function assistantPart(chatId: number | string, toolCallId: string) {
    return (await stored(chatId))
      .filter(({ role }) => role === 'assistant')
      .flatMap(({ parts }) => parts)
      .find((part) => part.toolCallId === toolCallId);
  }

  const hooked = () => (booted.frogbot.agents as Record<string, AgentInstance>)[hookedAgentSlug];

  const lastRequest = () => JSON.stringify(model.requests.at(-1)!.messages);

  it('runs config hooks, then plugin hooks, then agent hooks', async () => {
    control.trace = true;
    model.respond({ toolCalls: [call('note')] }, { text: 'Noted.' });

    await start();

    expect(hookLog).toEqual(
      ['transformToolInput', 'beforeToolCall', 'afterToolCall'].flatMap((hook) =>
        ['config', 'plugin', 'agent'].map((source) => `${hook}:${source}`),
      ),
    );
  });

  it('shows the rewritten input for approval, runs it, and keeps it across reload', async () => {
    control.upperCase = true;
    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start();

    expect(paused.body.pending).toEqual([
      expect.objectContaining({ toolName: 'close_ticket', input: { ticket: 'T-1' } }),
    ]);

    model.respond({ text: 'Closed.' });

    await expect(settle(paused.body.chatId, 'call-close_ticket')).resolves.toMatchObject({
      body: { status: 'completed' },
    });
    expect(toolRuns).toEqual([
      expect.objectContaining({ tool: 'close_ticket', input: { ticket: 'T-1' } }),
    ]);
    await expect(assistantPart(paused.body.chatId, 'call-close_ticket')).resolves.toMatchObject({
      state: 'output-available',
      input: { ticket: 'T-1' },
    });

    model.respond({ text: 'Anything else?' });

    await expect(start({ chatId: paused.body.chatId, prompt: 'Thanks' })).resolves.toMatchObject({
      status: 200,
      body: { status: 'completed' },
    });
  });

  it('keeps a chat loading after a transform hook changes', async () => {
    control.upperCase = true;
    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start();

    model.respond({ text: 'Closed.' });

    await settle(paused.body.chatId, 'call-close_ticket');

    control.upperCase = false;
    model.respond({ text: 'Anything else?' });

    await expect(start({ chatId: paused.body.chatId, prompt: 'Thanks' })).resolves.toMatchObject({
      status: 200,
      body: { status: 'completed' },
    });
  });

  it('runs an approved call whose schema transforms its input, and loads the chat after', async () => {
    model.respond({ toolCalls: [{ id: 'call-count', name: 'count', input: { n: '5' } }] });

    const paused = await start();

    model.respond({ text: 'Counted.' });

    await expect(settle(paused.body.chatId, 'call-count')).resolves.toMatchObject({
      status: 200,
      body: { status: 'completed' },
    });
    expect(toolRuns).toEqual([expect.objectContaining({ tool: 'count', input: { n: 5 } })]);

    model.respond({ text: 'Hi.' });

    await expect(start({ chatId: paused.body.chatId, prompt: 'Hello?' })).resolves.toMatchObject({
      status: 200,
    });
  });

  it('does not run a waiting call when a transform changes before approval', async () => {
    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start();

    control.upperCase = true;
    model.respond({ text: 'Could not.' });

    await expect(settle(paused.body.chatId, 'call-close_ticket')).resolves.toMatchObject({
      status: 200,
    });
    expect(toolRuns).toEqual([]);
  });

  it('does not run a call whose transform throws, and hides the error', async () => {
    control.transformThrows = true;
    model.respond({ toolCalls: [call('note')] }, { text: 'Could not.' });

    await start();

    expect(toolRuns).toEqual([]);
    expect(lastRequest()).toContain('Not run: a hook failed while preparing this call.');
    expect(lastRequest()).not.toContain('transform-secret-boom');
  });

  it('denies on resume when a later hook denies after an earlier ask', async () => {
    control.decide = () => ({ decision: 'ask' });
    model.respond({ toolCalls: [call('note')] });

    const paused = await start();

    control.decideLater = () => ({ decision: 'deny', reason: 'Frozen now.' });
    model.respond({ text: 'Done.' });

    await settle(paused.body.chatId, 'call-note');

    expect(toolRuns).toEqual([]);
  });

  it('passes the chat to tools', async () => {
    model.respond({ toolCalls: [call('note')] }, { text: 'Noted.' });

    const { body } = await start();

    expect(toolRuns).toEqual([
      expect.objectContaining({ tool: 'note', chat: { id: body.chatId }, mode: undefined }),
    ]);
  });

  it('denies when a later hook denies after an earlier ask, without running the tool', async () => {
    control.decide = () => ({ decision: 'ask' });
    control.decideLater = () => ({ decision: 'deny', reason: 'Frozen.' });
    model.respond({ toolCalls: [call('note')] }, { text: 'It is frozen.' });

    const { body } = await start();

    expect(body.status).toBe('completed');
    expect(toolRuns).toEqual([]);
    expect(lastRequest()).toContain('Frozen.');
  });

  it('denies a call whose hook throws, with a generic reason', async () => {
    control.decide = () => {
      throw new Error('policy service down');
    };

    model.respond({ toolCalls: [call('note')] }, { text: 'Blocked.' });

    await start();

    expect(toolRuns).toEqual([]);
    expect(lastRequest()).toContain('Not run: a hook blocked this call.');
    expect(lastRequest()).not.toContain('policy service down');
  });

  it("asks on a tool with no approval, and auto approve doesn't settle it", async () => {
    control.decide = () => ({ decision: 'ask', reason: 'Notes need a look.' });
    model.respond({ toolCalls: [call('note')] });

    const paused = await start({ autoApprove: true });

    expect(paused.body.status).toBe('awaiting-input');
    expect(paused.body.pending).toEqual([
      expect.objectContaining({ toolName: 'note', approval: { reason: 'Notes need a look.' } }),
    ]);
    expect(toolRuns).toEqual([]);

    model.respond({ text: 'Noted.' });

    await settle(paused.body.chatId, 'call-note');

    expect(toolRuns).toEqual([expect.objectContaining({ tool: 'note' })]);
  });

  it("lets allow settle a tool's ask but not a required approval", async () => {
    control.decide = () => ({ decision: 'allow' });
    model.respond({ toolCalls: [call('close_ticket'), call('delete_ticket')] });

    const paused = await start();

    expect(paused.body.pending?.map(({ toolName }) => toolName)).toEqual(['delete_ticket']);
  });

  it('gives a hook ask the not-approvable result when nobody can answer', async () => {
    control.decide = () => ({ decision: 'ask' });
    model.respond({ toolCalls: [call('note')] }, { text: 'Could not.' });

    await hooked().generate({
      prompt: 'Handle t-1.',
      overrideAccess: true,
    });

    expect(toolRuns).toEqual([]);
    expect(lastRequest()).toContain(NOT_APPROVABLE);
  });

  it('lets afterToolCall replace the result, and a throwing one hides it', async () => {
    control.after = ({ result }) => ({ result: String(result).replace('secret-123', '[hidden]') });
    model.respond({ toolCalls: [call('note')] }, { text: 'Noted.' });

    const replaced = await start();

    expect(lastRequest()).toContain('note t-1: [hidden]');
    expect(lastRequest()).not.toContain('secret-123');
    await expect(assistantPart(replaced.body.chatId, 'call-note')).resolves.toMatchObject({
      output: 'note t-1: [hidden]',
    });

    control.after = () => {
      throw new Error('redactor down');
    };

    model.respond({ toolCalls: [call('note', 't-2', 'call-2')] }, { text: 'Failed.' });

    const failed = await start();

    expect(lastRequest()).not.toContain('secret-123');
    await expect(assistantPart(failed.body.chatId, 'call-2')).resolves.toMatchObject({
      state: 'output-error',
    });
  });

  it('runs beforeTurn once across two approvals and afterTurn after each save', async () => {
    control.context = 'Plan before acting.';
    model.respond({ toolCalls: [call('close_ticket', 't-1', 'call-1')] });

    const paused = await start();

    expect(JSON.stringify(model.requests[0].messages)).toContain('Plan before acting.');

    const turnRequests = model.requests.length;

    model.respond({ toolCalls: [call('close_ticket', 't-2', 'call-2')] });

    await settle(paused.body.chatId, 'call-1');

    model.respond({ text: 'Both closed.' });

    await settle(paused.body.chatId, 'call-2');

    expect(
      model.requests
        .slice(turnRequests)
        .every(({ messages }) => JSON.stringify(messages).includes('Plan before acting.')),
    ).toBe(true);

    await vi.waitFor(() => expect(turnLog).toHaveLength(4));

    const [first] = turnLog;

    expect(turnLog).toEqual([
      { hook: 'beforeTurn', turnId: first.turnId },
      expect.objectContaining({ hook: 'afterTurn', turnId: first.turnId, outcome: 'awaiting' }),
      expect.objectContaining({ hook: 'afterTurn', turnId: first.turnId, outcome: 'awaiting' }),
      expect.objectContaining({ hook: 'afterTurn', turnId: first.turnId, outcome: 'completed' }),
    ]);
    expect(turnLog[3].parts).toBeGreaterThan(0);
  });

  it('runs beforeTurn once when a turn pauses for a question and resumes with the answer', async () => {
    control.context = 'Plan before acting.';
    model.respond({ toolCalls: [{ id: 'call-question', name: 'question', input: questionInput }] });

    const paused = await start();

    expect(paused.body).toMatchObject({ status: 'awaiting-input' });

    model.respond({ text: 'Blue it is.' });

    await expect(
      post(`/agents/${hookedAgentSlug}/chats/${paused.body.chatId}/settle`, {
        toolCallId: 'call-question',
        output: { answers: [{ header: 'Color', selected: ['Blue'] }] },
      }),
    ).resolves.toMatchObject({ status: 200 });

    expect(lastRequest()).toContain('Plan before acting.');

    await vi.waitFor(() =>
      expect(turnLog.at(-1)).toMatchObject({ hook: 'afterTurn', outcome: 'completed' }),
    );

    expect(turnLog.filter(({ hook }) => hook === 'beforeTurn')).toHaveLength(1);
    expect(new Set(turnLog.map(({ turnId }) => turnId)).size).toBe(1);
  });

  it('runs beforeTurn and afterTurn once across a multi-step tool loop', async () => {
    model.respond(
      { toolCalls: [call('note', 't-1', 'call-1')] },
      { toolCalls: [call('note', 't-2', 'call-2')] },
      { text: 'Noted both.' },
    );

    await expect(start()).resolves.toMatchObject({ body: { status: 'completed' } });

    expect(toolRuns).toHaveLength(2);

    await vi.waitFor(() => expect(turnLog).toHaveLength(2));

    expect(turnLog).toEqual([
      { hook: 'beforeTurn', turnId: turnLog[0].turnId },
      expect.objectContaining({
        hook: 'afterTurn',
        turnId: turnLog[0].turnId,
        outcome: 'completed',
      }),
    ]);
  });

  it('reports a turn that fails, and one that is stopped', async () => {
    model.respond({ error: { status: 400, body: { error: { message: 'bad request' } } } });

    await start();

    await vi.waitFor(() =>
      expect(turnLog.at(-1)).toMatchObject({ hook: 'afterTurn', outcome: 'failed' }),
    );

    model.respond({ text: 'Hello.' });

    const { body } = await start();

    let release!: () => void;
    const controller = new AbortController();

    model.respond({ text: 'Slow.', hold: new Promise<void>((resolve) => (release = resolve)) });

    const turn = await hooked().streamMessage({
      chatId: body.chatId,
      prompt: 'Again.',
      overrideAccess: true,
      abortSignal: controller.signal,
    });

    controller.abort();
    release();

    expect(turn).toHaveProperty('persistence');

    await (turn as { persistence: Promise<void> }).persistence.catch(() => {});

    await vi.waitFor(() =>
      expect(turnLog.at(-1)).toMatchObject({ hook: 'afterTurn', outcome: 'stopped' }),
    );
  });

  it('approves a transformed call through the chat request, as the chat UI does', async () => {
    control.upperCase = true;
    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start();
    const assistant = (await stored(paused.body.chatId)).find(({ role }) => role === 'assistant')!;

    model.respond({ text: 'Closed.' });

    const resumed = await post(`/agents/${hookedAgentSlug}`, {
      chatId: paused.body.chatId,
      messages: [
        {
          id: assistant.id,
          role: 'assistant',
          parts: assistant.parts.map((part) =>
            part.toolCallId === 'call-close_ticket'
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

    expect(resumed.status).toBe(200);
    expect(toolRuns).toEqual([
      expect.objectContaining({ tool: 'close_ticket', input: { ticket: 'T-1' } }),
    ]);
  });

  it('keeps a chat loading after a transform changes, on a tool whose schema transforms input', async () => {
    control.transform = ({ tool, input }) =>
      tool.slug === 'count' ? { n: Math.min((input as { n: number }).n, 3) } : undefined;

    model.respond({ toolCalls: [{ id: 'call-count', name: 'count', input: { n: '5' } }] });

    const paused = await start();

    expect(paused.body.pending).toEqual([
      expect.objectContaining({ toolName: 'count', input: { n: 3 } }),
    ]);

    model.respond({ text: 'Counted.' });

    await expect(settle(paused.body.chatId, 'call-count')).resolves.toMatchObject({
      status: 200,
      body: { status: 'completed' },
    });

    delete control.transform;
    model.respond({ text: 'Anything else?' });

    await expect(start({ chatId: paused.body.chatId, prompt: 'Thanks' })).resolves.toMatchObject({
      status: 200,
    });
  });

  it('blocks a waiting call whose transform changed before approval, on a tool whose schema transforms input', async () => {
    control.transform = ({ tool, input }) =>
      tool.slug === 'count' ? { n: Math.min((input as { n: number }).n, 3) } : undefined;

    model.respond({ toolCalls: [{ id: 'call-count', name: 'count', input: { n: '5' } }] });

    const paused = await start();

    expect(paused.body.pending).toEqual([
      expect.objectContaining({ toolName: 'count', input: { n: 3 } }),
    ]);

    delete control.transform;
    model.respond({ text: 'Could not count.' });

    await expect(settle(paused.body.chatId, 'call-count')).resolves.toMatchObject({
      status: 200,
      body: { status: 'completed' },
    });
    expect(toolRuns).toEqual([]);
    expect(await assistantPart(paused.body.chatId, 'call-count')).toMatchObject({
      state: 'output-denied',
      approval: { approved: false },
    });

    model.respond({ text: 'Anything else?' });

    await expect(start({ chatId: paused.body.chatId, prompt: 'Thanks' })).resolves.toMatchObject({
      status: 200,
      body: { status: 'completed' },
    });
  });

  it('keeps a chat loading after a transform returns input outside the tool schema', async () => {
    control.transform = ({ tool, input }) =>
      tool.slug === 'search' ? { ...(input as object), limit: 10 } : undefined;

    model.respond(
      { toolCalls: [{ id: 'call-search', name: 'search', input: { limit: 2 } }] },
      { text: 'Found.' },
    );

    const first = await start();

    expect(toolRuns).toEqual([expect.objectContaining({ tool: 'search', input: { limit: 10 } })]);

    model.respond({ text: 'Anything else?' });

    await expect(start({ chatId: first.body.chatId, prompt: 'Thanks' })).resolves.toMatchObject({
      status: 200,
    });
  });

  it('runs afterTurn with a final outcome when a denial without a reason ends the turn', async () => {
    model.respond({ toolCalls: [call('close_ticket')] });

    const paused = await start();

    await vi.waitFor(() => expect(turnLog.at(-1)).toMatchObject({ outcome: 'awaiting' }));

    await expect(settle(paused.body.chatId, 'call-close_ticket', false)).resolves.toMatchObject({
      status: 200,
    });

    await vi.waitFor(() =>
      expect(turnLog.at(-1)).toMatchObject({
        hook: 'afterTurn',
        turnId: turnLog[0].turnId,
        outcome: 'stopped',
      }),
    );
  });

  it('sends the new beforeTurn context when a person edits and resends their last message', async () => {
    control.context = 'CTX-A-OLD';
    model.respond({ text: 'First.' });

    const first = await start();
    const user = (await stored(first.body.chatId)).find(({ role }) => role === 'user')!;

    control.context = 'CTX-B-NEW';
    model.respond({ text: 'Edited.' });

    const edited = await post(`/agents/${hookedAgentSlug}`, {
      chatId: first.body.chatId,
      messages: [{ id: user.id, role: 'user', parts: [{ type: 'text', text: 'Handle t-2.' }] }],
    });

    expect(edited.status).toBe(200);
    expect(lastRequest()).toContain('CTX-B-NEW');
    expect(lastRequest()).not.toContain('CTX-A-OLD');
  });
});
