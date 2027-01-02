import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBotRequest, StartThreadResult, Tool, ToolCtx } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { findTurnState } from '../../packages/frogbot/src/chat/turn/state.js';
import { reportThreadEnds } from '../../packages/frogbot/src/chat/turn/threadNotice.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel, StubChatRequest } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import type { Chat } from './frogbot-types.js';
import {
  approverAgentSlug,
  chatsSlug,
  messagesSlug,
  modelPort,
  threaderAgentSlug,
  usersSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const turnsSlug = 'frogbot-chat-turns';

const close = { id: 'call-close', name: 'close_ticket', input: { ticket: 'T-1' } };

const from = (instructions: string) => (request: StubChatRequest) =>
  request.messages.some(
    ({ role, content }) => role === 'system' && JSON.stringify(content).includes(instructions),
  );

const threader = from('Hand work to threads.');
const approver = from('Ask before changing tickets.');

const lastUserText = (request: StubChatRequest) =>
  JSON.stringify(request.messages.filter(({ role }) => role === 'user').at(-1)?.content ?? '');

function gate(): { hold: Promise<void>; release: () => void } {
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { hold, release };
}

describe('thread results: telling the parent, and how often it wakes', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let req: FrogBotRequest;
  let headers: Record<string, string>;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'thread-wakes');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'owner@thread-wakes.test', password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    req = await booted.frogbot.createRequest({ user: { ...user, collection: usersSlug } });

    const login = await fetch(`${booted.baseUrl}/api/${usersSlug}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@thread-wakes.test', password: 'frogbot-int-password' }),
    });

    const { token } = (await login.json()) as { token: string };

    headers = { 'content-type': 'application/json', Authorization: `JWT ${token}` };
  });

  afterEach(async () => {
    await vi.waitFor(async () => {
      const { docs } = await booted.frogbot.find({
        collection: turnsSlug,
        where: { state: { equals: 'running' } },
        depth: 0,
        pagination: false,
        overrideAccess: true,
      });

      if (docs.length > 0) throw new Error('A turn is still running.');
    });

    model.reset();
    delete booted.frogbot.agents[threaderAgentSlug].config.coordinator!.maxWakes;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function parentChat(data: Record<string, unknown> = {}): Promise<Chat> {
    return booted.frogbot.create({
      collection: chatsSlug,
      data: { user: req.user!.id, agent: threaderAgentSlug, title: 'Plan the release', ...data },
      overrideAccess: true,
    });
  }

  async function stored(id: number | string): Promise<Chat> {
    return booted.frogbot.findByID({ collection: chatsSlug, id, depth: 0, overrideAccess: true });
  }

  async function turnOf(id: number | string) {
    return booted.frogbot.findByID({
      collection: turnsSlug,
      id: String(id),
      depth: 0,
      disableErrors: true,
      overrideAccess: true,
    });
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

  const notices = async (chatId: number | string) =>
    (await messages(chatId)).filter(({ clientNonce }) => clientNonce?.startsWith('thread-notice:'));

  async function start(parent: Chat, toolCallId: string): Promise<number | string> {
    const tool = booted.frogbot.agents[threaderAgentSlug].config.tools?.find(
      (candidate) => candidate.slug === 'start_thread',
    ) as Tool;

    const ctx: ToolCtx = {
      req,
      agent: { slug: threaderAgentSlug, runId: 'run-1', chatId: parent.id, toolCallId },
      overrideAccess: false,
    };

    const result = (await tool.execute(
      tool.inputSchema.parse({
        agent: approverAgentSlug,
        title: `Close ${toolCallId}`,
        prompt: 'Close T-1.',
      }),
      ctx,
    )) as StartThreadResult;

    if (!('threadId' in result)) throw new Error(`Expected a thread: ${result.error}`);

    return result.threadId;
  }

  async function idle(chatId: number | string): Promise<void> {
    await vi.waitFor(async () => expect((await turnOf(chatId))?.state ?? 'idle').toBe('idle'));
  }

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

  const wakes = () => model.requests.filter(threader).length;

  const settle = () =>
    // eslint-disable-next-line no-restricted-syntax -- proves no turn starts: a drain that runs nothing leaves no event to wait on
    new Promise((resolve) => setTimeout(resolve, 300));

  async function send(parent: Chat, prompt: string, extra: Record<string, unknown> = {}) {
    const response = await fetch(`${booted.baseUrl}/api/agents/${threaderAgentSlug}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ chatId: parent.id, prompt, ...extra }),
    });

    return response.status;
  }

  async function stop(parent: Chat): Promise<number> {
    const response = await fetch(
      `${booted.baseUrl}/api/agents/${threaderAgentSlug}/chats/${parent.id}/stop`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ turnId: (await turnOf(parent.id))?.attempt }),
      },
    );

    return response.status;
  }

  async function resume(parent: Chat, agent = threaderAgentSlug): Promise<number> {
    const response = await fetch(
      `${booted.baseUrl}/api/agents/${agent}/chats/${parent.id}/threads/resume`,
      { method: 'POST', headers },
    );

    return response.status;
  }

  async function finishThread(parent: Chat, toolCallId: string, text: string, wakesAfter: number) {
    const before = (await notices(parent.id)).length;

    model.respond({ when: approver, text });

    await start(parent, toolCallId);

    await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(before + 1));
    await vi.waitFor(() => expect(wakes()).toBe(wakesAfter));
    await idle(parent.id);
  }

  async function heldResults(parent: Chat): Promise<number> {
    const response = await fetch(
      `${booted.baseUrl}/api/agents/${threaderAgentSlug}/chats/${parent.id}/pending`,
      { headers },
    );

    return ((await response.json()) as { heldThreadResults: number }).heldThreadResults;
  }

  it('tells an idle parent once when a thread is done, and wakes it to read the result', async () => {
    const parent = await parentChat();

    model.respond(
      { when: approver, text: 'Closed T-1.' },
      { when: threader, text: 'The ticket is closed.' },
    );

    const threadId = await start(parent, 'call-1');

    await vi.waitFor(() => expect(wakes()).toBe(1));
    await idle(parent.id);

    const [notice, ...rest] = await notices(parent.id);

    expect(rest).toEqual([]);
    expect(notice).toMatchObject({
      role: 'user',
      status: 'active',
      author: { user: { id: req.user!.id }, via: 'code' },
      clientNonce: expect.stringMatching(new RegExp(`^thread-notice:${threadId}:.+:completed$`)),
    });
    expect(notice.parts).toEqual([
      {
        type: 'text',
        text: expect.stringContaining(
          `(threadId ${threadId}) is done.\n\nIts last reply:\nClosed T-1.`,
        ),
      },
    ]);
    expect(lastUserText(model.requests.filter(threader)[0])).toContain('Closed T-1.');
    expect((await messages(parent.id)).at(-1)).toMatchObject({ role: 'assistant' });
    expect((await turnOf(parent.id))?.threadWakes).toBe(1);
  });

  it('names the other threads still working, and only those of this chat', async () => {
    const parent = await parentChat();
    const other = await parentChat();
    const thread = { kind: 'thread', agent: approverAgentSlug, status: 'working' };
    const working = await parentChat({ ...thread, parentChat: parent.id, title: 'Web page' });

    await parentChat({ ...thread, parentChat: parent.id, title: 'Finished', status: 'done' });
    await parentChat({ ...thread, parentChat: other.id, title: 'Elsewhere' });
    model.respond({ when: approver, text: 'Closed T-1.' });

    await start(parent, 'call-1');
    await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(1));
    await vi.waitFor(() => expect(wakes()).toBe(1));
    await idle(parent.id);

    const [notice] = await notices(parent.id);

    expect(JSON.stringify(notice.parts)).toContain(
      `Still working: \\"Web page\\" (threadId ${working.id}). Each result`,
    );
  });

  it('changes only the status of a thread that blocks, and tells the parent when it ends', async () => {
    const parent = await parentChat();

    model.respond({ when: approver, toolCalls: [close] });

    const threadId = await start(parent, 'call-1');

    await vi.waitFor(async () => expect((await stored(threadId)).status).toBe('blocked'));

    expect(await notices(parent.id)).toEqual([]);
    expect(wakes()).toBe(0);

    const denied = await fetch(
      `${booted.baseUrl}/api/agents/${approverAgentSlug}/chats/${threadId}/settle`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ toolCallId: 'call-close', approved: false, reason: 'No.' }),
      },
    );

    expect(denied.status).toBe(200);

    await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(1));
    await vi.waitFor(() => expect(wakes()).toBe(1));
    await idle(parent.id);
  });

  it('sends one notice for a repeat of the same end', async () => {
    const parent = await parentChat();

    model.respond({ when: approver, text: 'Closed T-1.' });

    const threadId = await start(parent, 'call-1');

    await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(1));
    await vi.waitFor(() => expect(wakes()).toBe(1));
    await idle(parent.id);

    const [{ clientNonce }] = await notices(parent.id);
    const turnId = clientNonce!.split(':').at(-2)!;

    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(threadId) } },
      data: { threadEnds: [{ turnId, outcome: 'completed' }], threadEndsVersion: 'again' },
    });

    const repeat = () => reportThreadEnds({ req: req as never, threadId });

    await Promise.all([repeat(), repeat()]);

    expect(await notices(parent.id)).toHaveLength(1);
    expect(wakes()).toBe(1);
  });

  it('gives a busy parent every result that came in, in one turn', async () => {
    const parent = await parentChat();
    const busy = gate();

    model.respond({ when: threader, text: 'Thinking.', hold: busy.hold });

    const running = parentTurn(parent, 'Plan it.');

    await vi.waitFor(() => expect(wakes()).toBe(1));

    model.respond({ when: approver, text: 'First.' }, { when: approver, text: 'Second.' });

    await start(parent, 'call-1');
    await start(parent, 'call-2');

    await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(2));

    model.respond({ when: threader, text: 'Both are done.' });
    busy.release();
    await running;

    await vi.waitFor(() => expect(wakes()).toBe(2));
    await idle(parent.id);

    const woken = model.requests.filter(threader)[1];
    const read = woken.messages.filter(({ role }) => role === 'user').map(({ content }) => content);

    expect(JSON.stringify(read)).toContain('First.');
    expect(JSON.stringify(read)).toContain('Second.');
    expect((await notices(parent.id)).map(({ status }) => status)).toEqual(['active', 'active']);
    expect((await turnOf(parent.id))?.threadWakes).toBe(1);
  });

  it('runs three unattended parent turns, keeps the fourth result, and delivers it on resume', async () => {
    const parent = await parentChat();

    for (const [index, toolCallId] of ['call-1', 'call-2', 'call-3', 'call-4'].entries()) {
      model.respond({ when: approver, text: `Result ${index + 1}.` });

      await start(parent, toolCallId);

      await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(index + 1));
      await vi.waitFor(() => expect(wakes()).toBe(Math.min(index + 1, 3)));
      await idle(parent.id);
    }

    expect(wakes()).toBe(3);
    expect(await heldResults(parent)).toBe(1);
    expect((await notices(parent.id)).map(({ status }) => status)).toEqual([
      'active',
      'active',
      'active',
      'queued',
    ]);

    const resumed = await fetch(
      `${booted.baseUrl}/api/agents/${threaderAgentSlug}/chats/${parent.id}/threads/resume`,
      { method: 'POST', headers },
    );

    expect(resumed.status).toBe(202);

    await vi.waitFor(() => expect(wakes()).toBe(4));
    await idle(parent.id);

    expect(lastUserText(model.requests.filter(threader)[3])).toContain('Result 4.');
    expect((await turnOf(parent.id))?.threadWakes).toBe(0);
    expect(await heldResults(parent)).toBe(0);
  });

  it("hands held results to the person's next turn, and counts again from zero", async () => {
    const parent = await parentChat();

    for (const [index, toolCallId] of ['call-1', 'call-2', 'call-3', 'call-4'].entries()) {
      model.respond({ when: approver, text: `Result ${index + 1}.` });

      await start(parent, toolCallId);

      await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(index + 1));
      await vi.waitFor(() => expect(wakes()).toBe(Math.min(index + 1, 3)));
      await idle(parent.id);
    }

    expect(wakes()).toBe(3);

    const sent = await fetch(`${booted.baseUrl}/api/agents/${threaderAgentSlug}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ chatId: parent.id, prompt: 'Keep going.' }),
    });

    expect(sent.status).toBe(200);

    await idle(parent.id);

    const answered = model.requests.filter(threader)[3];
    const read = answered.messages.filter(({ role }) => role === 'user').slice(-2);

    expect(wakes()).toBe(4);
    expect(JSON.stringify(read[0].content)).toContain('Result 4.');
    expect(JSON.stringify(read[1].content)).toContain('Keep going.');
    expect((await notices(parent.id)).at(-1)?.status).toBe('active');
    expect((await turnOf(parent.id))?.threadWakes).toBe(0);
  });

  it('holds results after the person stops the parent, until a resume', async () => {
    const parent = await parentChat();
    const busy = gate();

    model.respond({ when: threader, text: 'Thinking.', hold: busy.hold });

    const running = parentTurn(parent, 'Plan it.');

    await vi.waitFor(() => expect(wakes()).toBe(1));

    const stopped = await fetch(
      `${booted.baseUrl}/api/agents/${threaderAgentSlug}/chats/${parent.id}/stop`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ turnId: (await turnOf(parent.id))?.attempt }),
      },
    );

    expect(stopped.status).toBe(202);

    busy.release();
    await running;
    await idle(parent.id);

    model.respond({ when: approver, text: 'Closed T-1.' });

    await start(parent, 'call-1');

    await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(1));
    await idle(parent.id);

    expect(wakes()).toBe(1);
    expect((await notices(parent.id))[0].status).toBe('queued');
    expect((await turnOf(parent.id))?.threadsHeld).toBe(true);
    expect(await heldResults(parent)).toBe(1);

    const resumed = await fetch(
      `${booted.baseUrl}/api/agents/${threaderAgentSlug}/chats/${parent.id}/threads/resume`,
      { method: 'POST', headers },
    );

    expect(resumed.status).toBe(202);

    await vi.waitFor(() => expect(wakes()).toBe(2));
    await idle(parent.id);

    expect((await turnOf(parent.id))?.threadsHeld).toBe(false);
  });

  it('tells the parent that a thread failed', async () => {
    const parent = await parentChat();

    model.respond({ when: approver, error: { status: 400, body: { error: { message: 'Bad.' } } } });

    const threadId = await start(parent, 'call-1');

    await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(1));
    await vi.waitFor(() => expect(wakes()).toBe(1));
    await idle(parent.id);

    expect((await notices(parent.id))[0].parts).toEqual([
      {
        type: 'text',
        text: expect.stringContaining(`(threadId ${threadId}) failed before it finished.`),
      },
    ]);
  });

  it('refuses a resume from someone who may not write to the chat', async () => {
    const parent = await parentChat();

    const resumed = await fetch(
      `${booted.baseUrl}/api/agents/${threaderAgentSlug}/chats/${parent.id}/threads/resume`,
      { method: 'POST', headers: { 'content-type': 'application/json' } },
    );

    expect(resumed.status).toBeGreaterThanOrEqual(400);
  });

  it("keeps a thread's result in a parent that came from a channel, and wakes it", async () => {
    const parent = await parentChat({
      channel: 'slack',
      externalId: 'wakes-thread',
      channelKey: `wakes-${Date.now()}`,
    });

    model.respond({ when: approver, text: 'Closed T-1.' }, { when: threader, text: 'Noted.' });

    await start(parent, 'call-1');

    await vi.waitFor(() => expect(wakes()).toBe(1));
    await idle(parent.id);

    const [notice] = await notices(parent.id);

    expect(notice.deletedAt ?? null).toBeNull();
    expect(notice.status).toBe('active');
  });

  it('runs nothing for a thread result after a Stop, not even a message queued before it', async () => {
    const parent = await parentChat();
    const busy = gate();
    const work = gate();

    model.respond({ when: approver, text: 'Closed T-1.', hold: work.hold });

    await start(parent, 'call-1');
    await vi.waitFor(() => expect(model.requests.filter(approver)).toHaveLength(1));

    model.respond({ when: threader, text: 'Thinking.', hold: busy.hold });

    const running = parentTurn(parent, 'Plan it.');

    await vi.waitFor(() => expect(wakes()).toBe(1));

    expect(await send(parent, 'Queued before stop.', { delivery: 'queue' })).toBe(202);
    expect(await stop(parent)).toBe(202);

    busy.release();
    await running;
    await idle(parent.id);

    work.release();

    await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(1));
    await idle(parent.id);
    await settle();
    await idle(parent.id);

    const queuedBefore = (await messages(parent.id)).find(({ parts }) =>
      JSON.stringify(parts).includes('Queued before stop.'),
    );

    expect(wakes()).toBe(1);
    expect(queuedBefore?.status).toBe('queued');
    expect((await notices(parent.id))[0].status).toBe('queued');
    expect(await heldResults(parent)).toBe(1);

    model.respond({ when: threader, text: 'Read it.' });
    model.respond({ when: threader, text: 'Now answering the queued message.' });

    expect(await resume(parent)).toBe(202);

    await vi.waitFor(() => expect(wakes()).toBe(3));
    await idle(parent.id);

    const [, resumed, next] = model.requests.filter(threader);

    expect(lastUserText(resumed)).toContain('Closed T-1.');
    expect(JSON.stringify(resumed.messages)).not.toContain('Queued before stop.');
    expect(lastUserText(next)).toContain('Queued before stop.');
  });

  it('answers 409 to a resume while the parent is busy, and keeps the results held', async () => {
    const parent = await parentChat();
    const coordinator = booted.frogbot.agents[threaderAgentSlug].config.coordinator!;

    coordinator.maxWakes = 1;

    await finishThread(parent, 'call-1', 'Result 1.', 1);
    await finishThread(parent, 'call-2', 'Result 2.', 1);

    expect(await heldResults(parent)).toBe(1);

    const busy = gate();

    model.respond({ when: threader, text: 'Code turn.', hold: busy.hold });

    const running = parentTurn(parent, 'From code.');

    await vi.waitFor(() => expect(wakes()).toBe(2));

    expect(await resume(parent)).toBe(409);

    busy.release();
    await running;
    await idle(parent.id);
    await settle();

    expect(wakes()).toBe(2);
    expect(await heldResults(parent)).toBe(1);

    model.respond({ when: threader, text: 'Read held.' });

    expect(await resume(parent)).toBe(202);

    await vi.waitFor(() => expect(wakes()).toBe(3));
    await idle(parent.id);

    expect(lastUserText(model.requests.filter(threader)[2])).toContain('Result 2.');
    expect((await turnOf(parent.id))?.threadWakes).toBe(0);
  });

  it('answers 404 to a resume for an agent without threads', async () => {
    const chat = await booted.frogbot.create({
      collection: chatsSlug,
      data: { user: req.user!.id, agent: approverAgentSlug },
      overrideAccess: true,
    });

    expect(await resume(chat, approverAgentSlug)).toBe(404);
  });

  it('tells the parent once when a stale lease is read as failed and the turn then finishes', async () => {
    const parent = await parentChat();
    const work = gate();

    model.respond(
      { when: approver, text: 'Closed T-1.', hold: work.hold },
      { when: threader, text: 'Read.' },
    );

    const threadId = await start(parent, 'call-1');

    await vi.waitFor(() => expect(model.requests.filter(approver)).toHaveLength(1));
    await vi.waitFor(async () => expect((await turnOf(threadId))?.state).toBe('running'));

    await booted.frogbot.update({
      collection: turnsSlug,
      id: String(threadId),
      data: { leaseUntil: new Date(Date.now() - 60_000).toISOString() },
      overrideAccess: true,
    });

    expect(
      await findTurnState({
        req: (await booted.frogbot.createRequest({})) as never,
        chatId: threadId,
      }),
    ).toBe('idle');

    await vi.waitFor(async () => expect(await notices(parent.id)).toHaveLength(1));

    work.release();

    await idle(threadId);
    await idle(parent.id);
    await settle();
    await idle(parent.id);

    expect(await notices(parent.id)).toHaveLength(1);
    expect((await stored(threadId)).lastOutcome).toBe('failed');
  });
});
