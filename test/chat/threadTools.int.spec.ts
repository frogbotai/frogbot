import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  FrogBotRequest,
  ListThreadsResult,
  MessageThreadResult,
  ReadThreadResult,
  StartThreadResult,
  Tool,
  ToolCtx,
} from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel, StubChatRequest } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import type { Chat } from './frogbot-types.js';
import {
  approvedCalls,
  approverAgentSlug,
  chatsSlug,
  messagesSlug,
  modelPort,
  refunderName,
  threaderAgentSlug,
  usersSlug,
  vaultAgentSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const close = { id: 'call-close', name: 'close_ticket', input: { ticket: 'T-1' } };

const from = (instructions: string) => (request: StubChatRequest) =>
  request.messages.some(
    ({ role, content }) => role === 'system' && JSON.stringify(content).includes(instructions),
  );

const threader = from('Hand work to threads.');
const approver = from('Ask before changing tickets.');

function gate(): { hold: Promise<void>; release: () => void } {
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { hold, release };
}

describe('thread tools: start, list, read and message background threads', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let req: FrogBotRequest;
  let headers: Record<string, string>;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'thread-tools');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'owner@thread-tools.test', password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    req = await booted.frogbot.createRequest({ user: { ...user, collection: usersSlug } });

    const login = await fetch(`${booted.baseUrl}/api/${usersSlug}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@thread-tools.test', password: 'frogbot-int-password' }),
    });

    const { token } = (await login.json()) as { token: string };

    headers = { 'content-type': 'application/json', Authorization: `JWT ${token}` };
  });

  afterEach(async () => {
    await vi.waitFor(async () => {
      const { docs } = await booted.frogbot.find({
        collection: chatsSlug,
        where: { status: { equals: 'working' } },
        depth: 0,
        pagination: false,
        overrideAccess: true,
      });

      if (docs.length > 0) throw new Error('A thread is still working.');
    });

    model.reset();
    approvedCalls.length = 0;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function parentChat(): Promise<Chat> {
    return booted.frogbot.create({
      collection: chatsSlug,
      data: { user: req.user!.id, agent: threaderAgentSlug, title: 'Plan the release' },
      overrideAccess: true,
    });
  }

  async function stored(id: number | string): Promise<Chat> {
    return booted.frogbot.findByID({ collection: chatsSlug, id, depth: 0, overrideAccess: true });
  }

  async function threadsOf(parent: Chat): Promise<Chat[]> {
    const { docs } = await booted.frogbot.find({
      collection: chatsSlug,
      where: { parentChat: { equals: parent.id } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    });

    return docs;
  }

  async function messages(chatId: number | string) {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      sort: ['createdAt', 'id'],
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return docs;
  }

  function call<T>(
    slug: string,
    parent: Chat,
    input: unknown,
    toolCallId = 'call-1',
    {
      caller = req,
      overrideAccess = false,
    }: { caller?: FrogBotRequest; overrideAccess?: boolean } = {},
  ): Promise<T> {
    const tool = booted.frogbot.agents[threaderAgentSlug].config.tools?.find(
      (candidate) => candidate.slug === slug,
    ) as Tool;

    const ctx: ToolCtx = {
      req: caller,
      agent: { slug: threaderAgentSlug, runId: 'run-1', chatId: parent.id, toolCallId },
      overrideAccess,
    };

    return Promise.resolve(tool.execute(tool.inputSchema.parse(input), ctx)) as Promise<T>;
  }

  const start = (
    parent: Chat,
    toolCallId = 'call-1',
    agent = approverAgentSlug,
    options?: { caller?: FrogBotRequest; overrideAccess?: boolean },
  ) =>
    call<StartThreadResult>(
      'start_thread',
      parent,
      { agent, title: 'Close the ticket', prompt: 'Close T-1.', context: 'The person asked.' },
      toolCallId,
      options,
    );

  async function otherPerson(): Promise<FrogBotRequest> {
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: {
        email: 'other@thread-tools.test',
        password: 'frogbot-int-password',
        name: refunderName,
      },
      overrideAccess: true,
    });

    return booted.frogbot.createRequest({ user: { ...user, collection: usersSlug } });
  }

  const threadIdOf = (result: StartThreadResult) => {
    if (!('threadId' in result)) throw new Error(`Expected a thread: ${result.error}`);

    return result.threadId;
  };

  const turnIdOf = (result: ReadThreadResult) => {
    if (!('turnId' in result) || !result.turnId) throw new Error('Expected a turn.');

    return result.turnId;
  };

  async function parentTurn(parent: Chat, prompt: string): Promise<void> {
    const turn = await booted.frogbot.agents[threaderAgentSlug].streamMessage({
      req,
      chatId: parent.id,
      prompt,
    });

    if (!('persistence' in turn)) throw new Error('Expected the turn to start.');

    await turn.consumeStream();
    await turn.persistence;
  }

  async function settle(chatId: number | string, body: Record<string, unknown>): Promise<number> {
    const response = await fetch(
      `${booted.baseUrl}/api/agents/${approverAgentSlug}/chats/${chatId}/settle`,
      { method: 'POST', headers, body: JSON.stringify(body) },
    );

    return response.status;
  }

  it('starts a thread from a parent turn and returns before the thread finishes', async () => {
    const parent = await parentChat();
    const child = gate();

    model.respond(
      {
        when: threader,
        toolCalls: [
          {
            id: 'call-start',
            name: 'start_thread',
            input: { agent: approverAgentSlug, title: 'Close the ticket', prompt: 'Close T-1.' },
          },
        ],
      },
      { when: threader, text: 'Started a thread.' },
      { when: approver, text: 'Closed T-1.', hold: child.hold },
    );

    await parentTurn(parent, 'Close T-1 in the background.');

    const [thread] = await threadsOf(parent);
    const reply = (await messages(parent.id)).at(-1)!;

    expect(reply.parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-start_thread',
        output: { threadId: thread.id, status: 'working' },
      }),
    );
    expect(thread).toMatchObject({
      agent: approverAgentSlug,
      kind: 'thread',
      title: 'Close the ticket',
      user: req.user!.id,
      status: 'working',
    });

    const parentTools = model.requests.find(threader)!.tools!.map(({ function: f }) => f.name);

    expect(parentTools).toEqual(
      expect.arrayContaining(['start_thread', 'list_threads', 'read_thread', 'message_thread']),
    );

    child.release();

    await vi.waitFor(async () => expect((await stored(thread.id)).status).toBe('done'));

    const threadTools = model.requests.find(approver)!.tools!.map(({ function: f }) => f.name);

    expect(threadTools).not.toContain('start_thread');
    expect(await messages(thread.id)).toMatchObject([
      { role: 'user', parts: [{ type: 'text', text: 'Close T-1.' }] },
      { role: 'assistant' },
    ]);
  });

  it('reads a blocked thread with its pending call, then its answer once settled', async () => {
    const parent = await parentChat();

    model.respond({ when: approver, toolCalls: [close] });

    const threadId = threadIdOf(await start(parent));

    await vi.waitFor(async () => expect((await stored(threadId)).status).toBe('blocked'));

    const blocked = await call<ReadThreadResult>('read_thread', parent, { threadId });

    expect(blocked).toEqual({
      threadId,
      status: 'blocked',
      turnId: expect.any(String),
      pending: [
        {
          toolCallId: 'call-close',
          toolName: 'close_ticket',
          input: { ticket: 'T-1' },
          approval: expect.any(Object),
        },
      ],
    });

    model.respond({ when: approver, text: 'Closed it.' });

    expect(await settle(threadId, { toolCallId: 'call-close', approved: true })).toBe(200);

    await vi.waitFor(async () => expect((await stored(threadId)).status).toBe('done'));

    expect(approvedCalls).toEqual([{ tool: 'close_ticket', input: { ticket: 'T-1' } }]);
    expect(await call<ReadThreadResult>('read_thread', parent, { threadId })).toEqual({
      threadId,
      status: 'done',
      turnId: expect.any(String),
      answer: 'Closed it.',
    });

    const [first] = await messages(threadId);

    expect(first.parts).toEqual([
      { type: 'text', text: 'Close T-1.' },
      { type: 'text', text: `Context from agent '${threaderAgentSlug}':\nThe person asked.` },
    ]);
  });

  it('returns the same thread for a retry of the same call, and creates no second chat', async () => {
    const parent = await parentChat();

    model.respond({ when: approver, toolCalls: [close] });

    const first = await start(parent, 'call-retry');

    await vi.waitFor(async () => expect((await stored(threadIdOf(first))).status).toBe('blocked'));

    expect(await start(parent, 'call-retry')).toEqual({
      threadId: threadIdOf(first),
      status: 'blocked',
    });
    expect(await threadsOf(parent)).toHaveLength(1);
    expect(model.requests.filter(approver)).toHaveLength(1);

    expect(
      await settle(threadIdOf(first), { toolCallId: 'call-close', approved: false, reason: 'No.' }),
    ).toBe(200);
  });

  it('refuses a thread past maxActive and creates nothing, then starts one once a thread ends', async () => {
    const parent = await parentChat();

    model.respond({ when: approver, toolCalls: [close] }, { when: approver, toolCalls: [close] });

    const ids = [
      threadIdOf(await start(parent, 'call-a')),
      threadIdOf(await start(parent, 'call-b')),
    ];

    await vi.waitFor(async () => {
      for (const id of ids) expect((await stored(id)).status).toBe('blocked');
    });

    expect(await start(parent, 'call-c')).toEqual({
      error: expect.stringContaining('already has 2 threads'),
      code: 'thread.limit',
    });
    expect(await threadsOf(parent)).toHaveLength(2);

    expect(await settle(ids[0], { toolCallId: 'call-close', approved: false, reason: 'No.' })).toBe(
      200,
    );

    await vi.waitFor(async () => expect((await stored(ids[0])).status).not.toBe('blocked'));

    const third = threadIdOf(await start(parent, 'call-c'));

    await vi.waitFor(async () => expect((await stored(third)).status).toBe('done'));

    expect(await settle(ids[1], { toolCallId: 'call-close', approved: false, reason: 'No.' })).toBe(
      200,
    );
  });

  it('lists the threads of the calling chat only, filtered by status', async () => {
    const parent = await parentChat();
    const other = await parentChat();

    const done = threadIdOf(await start(parent, 'call-done'));

    await vi.waitFor(async () => expect((await stored(done)).status).toBe('done'));

    model.respond({ when: approver, toolCalls: [close] });

    const blocked = threadIdOf(await start(parent, 'call-blocked'));
    const elsewhere = threadIdOf(await start(other, 'call-other'));

    await vi.waitFor(async () => {
      expect((await stored(blocked)).status).toBe('blocked');
      expect((await stored(elsewhere)).status).toBe('done');
    });

    expect(await call<ListThreadsResult>('list_threads', parent, {})).toEqual({
      threads: [
        {
          threadId: blocked,
          title: 'Close the ticket',
          agent: approverAgentSlug,
          status: 'blocked',
        },
        { threadId: done, title: 'Close the ticket', agent: approverAgentSlug, status: 'done' },
      ],
    });
    expect(
      await call<ListThreadsResult>('list_threads', parent, { status: ['blocked', 'failed'] }),
    ).toEqual({ threads: [expect.objectContaining({ threadId: blocked })] });

    for (const slug of ['read_thread', 'message_thread']) {
      expect(await call(slug, parent, { threadId: elsewhere, message: 'Go on.' })).toEqual({
        error: expect.stringContaining('is not a thread of this chat'),
        code: 'thread.not-found',
      });
    }

    expect(
      await settle(blocked, { toolCallId: 'call-close', approved: false, reason: 'No.' }),
    ).toBe(200);
  });

  it('messages a finished thread, which works on it, and refuses a turn that moved on', async () => {
    const parent = await parentChat();
    const threadId = threadIdOf(await start(parent));

    await vi.waitFor(async () => expect((await stored(threadId)).status).toBe('done'));

    const turnId = turnIdOf(await call<ReadThreadResult>('read_thread', parent, { threadId }));

    const before = (await messages(threadId)).length;

    expect(
      await call<MessageThreadResult>('message_thread', parent, {
        threadId,
        message: 'Now close T-2.',
        expectedTurnId: 'an-older-turn',
      }),
    ).toEqual({
      error: expect.stringContaining('moved on to another turn'),
      code: 'thread.turn-changed',
      currentTurnId: turnId,
    });
    expect(await messages(threadId)).toHaveLength(before);

    model.respond({ when: approver, text: 'Closed T-2.' });

    expect(
      await call<MessageThreadResult>('message_thread', parent, {
        threadId,
        message: 'Now close T-2.',
        expectedTurnId: turnId,
      }),
    ).toEqual({ threadId, sent: 'started' });

    await vi.waitFor(async () =>
      expect(await call('read_thread', parent, { threadId })).toMatchObject({
        status: 'done',
        answer: 'Closed T-2.',
      }),
    );

    expect((await messages(threadId)).slice(before)).toMatchObject([
      { role: 'user', parts: [{ type: 'text', text: 'Now close T-2.' }] },
      { role: 'assistant' },
    ]);
  });

  it('reads the latest answer through a manual checkpoint without reviving an earlier turn', async () => {
    const parent = await parentChat();
    model.respond({ when: approver, text: 'Closed T-1.' }, { when: approver, text: 'Closed T-2.' });
    const threadId = threadIdOf(await start(parent));
    const read = () => call<ReadThreadResult>('read_thread', parent, { threadId });

    await vi.waitFor(async () => expect(await read()).toMatchObject({ answer: 'Closed T-1.' }));
    await call('message_thread', parent, { threadId, message: 'Now close T-2.' });
    await vi.waitFor(async () => expect(await read()).toMatchObject({ answer: 'Closed T-2.' }));

    const reply = (await messages(threadId)).at(-1)!;
    const response = await fetch(`${booted.baseUrl}/api/frogbot/chat/compact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ chatId: threadId }),
    });

    expect(response.status).toBe(200);
    expect(await read()).toMatchObject({ status: 'done', answer: 'Closed T-2.' });

    await booted.frogbot.delete({ collection: messagesSlug, id: reply.id, overrideAccess: true });

    expect(await read()).not.toHaveProperty('answer');
  });

  it('queues a message for a blocked thread, which runs it after the person answers', async () => {
    const parent = await parentChat();

    model.respond({ when: approver, toolCalls: [close] });

    const threadId = threadIdOf(await start(parent));

    await vi.waitFor(async () => expect((await stored(threadId)).status).toBe('blocked'));

    expect(
      await call<MessageThreadResult>('message_thread', parent, { threadId, message: 'Also T-2.' }),
    ).toEqual({ threadId, sent: 'queued' });

    model.respond({ when: approver, text: 'Closed T-1.' }, { when: approver, text: 'And T-2.' });

    expect(await settle(threadId, { toolCallId: 'call-close', approved: true })).toBe(200);

    await vi.waitFor(async () =>
      expect(await call('read_thread', parent, { threadId })).toMatchObject({
        status: 'done',
        answer: 'And T-2.',
      }),
    );
  });

  it('sends only one of two parallel messages that expect the same turn', async () => {
    const parent = await parentChat();
    const threadId = threadIdOf(await start(parent));

    await vi.waitFor(async () => expect((await stored(threadId)).status).toBe('done'));

    const turnId = turnIdOf(await call<ReadThreadResult>('read_thread', parent, { threadId }));
    const hold = gate();

    model.respond({ when: approver, text: 'One.', hold: hold.hold });

    const send = (message: string, toolCallId: string) =>
      call<MessageThreadResult>(
        'message_thread',
        parent,
        { threadId, message, expectedTurnId: turnId },
        toolCallId,
      );

    const results = await Promise.all([send('A', 'call-a'), send('B', 'call-b')]);

    hold.release();

    expect(results).toEqual(
      expect.arrayContaining([
        { threadId, sent: 'started' },
        {
          error: expect.stringContaining('moved on to another turn'),
          code: 'thread.turn-changed',
          currentTurnId: expect.any(String),
        },
      ]),
    );

    await vi.waitFor(async () => expect((await stored(threadId)).status).toBe('done'));
  });

  it('steers a message into a working thread', async () => {
    const parent = await parentChat();
    const hold = gate();

    model.respond(
      { when: approver, text: 'Working.', hold: hold.hold },
      { when: approver, text: 'Steered.' },
    );

    const threadId = threadIdOf(await start(parent));

    await vi.waitFor(() => expect(model.requests.filter(approver)).toHaveLength(1));

    expect(
      await call<MessageThreadResult>('message_thread', parent, {
        threadId,
        message: 'Also this.',
        delivery: 'steer',
      }),
    ).toEqual({ threadId, sent: 'queued' });

    hold.release();

    await vi.waitFor(async () =>
      expect(await call('read_thread', parent, { threadId })).toMatchObject({
        status: 'done',
        answer: 'Steered.',
      }),
    );
  });

  it("refuses an agent the person can't use, and creates nothing", async () => {
    const parent = await parentChat();

    expect(await start(parent, 'call-vault', vaultAgentSlug)).toEqual({
      error: expect.any(String),
    });
    expect(await threadsOf(parent)).toEqual([]);
  });

  it("refuses start_thread from someone who doesn't own the chat, and creates nothing", async () => {
    const parent = await parentChat();
    const other = await otherPerson();

    expect(await start(parent, 'call-other', approverAgentSlug, { caller: other })).toEqual({
      error: expect.any(String),
    });
    expect(await threadsOf(parent)).toEqual([]);
  });

  it("refuses message_thread and read_thread from someone who doesn't own the chat, and runs nothing", async () => {
    const parent = await parentChat();

    model.respond({ when: approver, text: 'Closed T-1.' });

    const threadId = threadIdOf(await start(parent));

    await vi.waitFor(async () => expect((await stored(threadId)).status).toBe('done'));

    model.reset();

    const other = await otherPerson();
    const options = { caller: other };

    expect(
      await call<MessageThreadResult>(
        'message_thread',
        parent,
        { threadId, message: 'Refund T-1.' },
        'call-other',
        options,
      ),
    ).toEqual(expect.objectContaining({ error: expect.any(String) }));
    expect(
      await call<ReadThreadResult>('read_thread', parent, { threadId }, 'call-read', options),
    ).toEqual(expect.objectContaining({ error: expect.any(String) }));
    expect(await call<ListThreadsResult>('list_threads', parent, {}, 'call-list', options)).toEqual(
      { threads: [] },
    );
    expect(model.requests.filter(approver)).toHaveLength(0);
  });

  it("refuses a thread whose agent the person can't use on a trusted parent run", async () => {
    const parent = await parentChat();

    expect(await start(parent, 'call-vault', vaultAgentSlug, { overrideAccess: true })).toEqual({
      error: expect.any(String),
    });
    expect(await threadsOf(parent)).toEqual([]);
  });

  it("refuses to message a thread whose agent the person can't use, and runs nothing", async () => {
    const parent = await parentChat();
    const thread = await booted.frogbot.create({
      collection: chatsSlug,
      data: {
        user: req.user!.id,
        agent: vaultAgentSlug,
        title: 'Vault work',
        kind: 'thread',
        parentChat: parent.id,
      },
      overrideAccess: true,
    });

    expect(
      await call<MessageThreadResult>('message_thread', parent, {
        threadId: thread.id,
        message: 'Open the vault.',
      }),
    ).toEqual({ error: expect.any(String) });
    expect(await messages(thread.id)).toHaveLength(0);
  });

  it('lists every thread of the chat, past 50', async () => {
    const parent = await parentChat();

    for (let index = 0; index < 51; index += 1) {
      await booted.frogbot.create({
        collection: chatsSlug,
        data: {
          user: req.user!.id,
          agent: approverAgentSlug,
          title: `Thread ${index}`,
          kind: 'thread',
          parentChat: parent.id,
          status: 'done',
        },
        overrideAccess: true,
      });
    }

    const result = await call<ListThreadsResult>('list_threads', parent, {});

    expect('threads' in result && result.threads).toHaveLength(51);
  });

  it('lists only the agents the person may use in the start_thread description', async () => {
    const parent = await parentChat();

    model.respond({ when: threader, text: 'Done.' });

    await parentTurn(parent, 'Hello.');

    const startTool = model.requests
      .find(threader)!
      .tools!.find(({ function: f }) => f.name === 'start_thread') as {
      function: { description?: string };
    };

    expect(startTool.function.description).toContain(`- ${approverAgentSlug}`);
    expect(startTool.function.description).not.toContain(`- ${vaultAgentSlug}`);
  });
});
