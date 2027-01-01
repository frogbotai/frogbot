import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { AgentStreamMessageResult } from 'frogbot';
import { claimTurn, findTurnState, TURN_TASK_SLUG } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../../__helpers/shared/StubChatModel';
import {
  agentSlug,
  chatsSlug,
  memberName,
  messagesSlug,
  modelPort,
  notesSlug,
  turnEventsSlug,
  turnsSlug,
  usersSlug,
} from '../shared.js';
import { inlineAgentSlug } from './config.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const password = 'frogbot-int-password';

type TurnJob = {
  id: number | string;
  taskSlug: string;
  hasError?: boolean | null;
  error?: unknown;
  input: Record<string, unknown>;
  log?: Array<{ output?: { outcome?: string } | null }> | null;
  completedAt?: string | null;
};

function outcome(job: TurnJob): string | undefined {
  return job.log?.at(-1)?.output?.outcome;
}

type Chunk = { type: string; data?: { turnId?: string }; delta?: string; code?: string };

function turnOf(result: object): AgentStreamMessageResult {
  if ('status' in result) throw new Error(`Expected a turn, got ${String(result.status)}.`);

  return result as AgentStreamMessageResult;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

describe('chat turns as jobs', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let users: Record<string, { id: number | string; headers: Record<string, string> }>;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-job-turns');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    await booted.payload.db.deleteMany({ collection: 'payload-jobs', where: {} });

    users = {};

    for (const name of [memberName, 'Guest']) {
      const email = `${name.toLowerCase()}@frogbot.local`;
      const user = await booted.frogbot.create({
        collection: usersSlug,
        data: { email, password, name },
        overrideAccess: true,
      });

      const login = await booted.restClient.post<{ token: string }>(`/api/${usersSlug}/login`, {
        email,
        password,
      });

      users[name] = { id: user.id, headers: { Authorization: `JWT ${login.body.token}` } };
    }

    await booted.frogbot.create({
      collection: notesSlug,
      data: { text: 'Members only' },
      overrideAccess: true,
    });
  });

  afterEach(() => {
    model.reset();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  function post(
    route: string,
    body: unknown,
    { as = memberName, accept = 'application/json' }: { as?: string; accept?: string } = {},
  ) {
    return fetch(`${booted.baseUrl}/api${route}`, {
      method: 'POST',
      headers: { accept, 'content-type': 'application/json', ...users[as].headers },
      body: JSON.stringify(body),
    });
  }

  async function turnJobs(): Promise<TurnJob[]> {
    const { docs } = await booted.payload.db.find<TurnJob>({
      collection: 'payload-jobs',
      where: { taskSlug: { equals: TURN_TASK_SLUG } },
      sort: 'createdAt',
      limit: 0,
    });

    return docs;
  }

  async function finishedJobs(count: number): Promise<TurnJob[]> {
    return vi.waitFor(
      async () => {
        const jobs = await turnJobs();

        expect(jobs).toHaveLength(count);
        expect(jobs.every((job) => job.completedAt)).toBe(true);

        return jobs;
      },
      { timeout: 10_000 },
    );
  }

  async function turnState(chatId: number | string) {
    return findTurnState({ req: await booted.frogbot.createRequest({}), chatId });
  }

  async function assistantTexts(chatId: number | string): Promise<string[]> {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId }, role: { equals: 'assistant' } },
      sort: 'createdAt',
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return docs.map((doc) => String((doc as { text?: string | null }).text ?? ''));
  }

  async function lastOutcome(chatId: number | string): Promise<string | null | undefined> {
    const chat = await booted.frogbot.findByID({
      collection: chatsSlug,
      id: chatId,
      depth: 0,
      overrideAccess: true,
    });

    return chat.lastOutcome;
  }

  async function newChat(): Promise<number | string> {
    const chat = await booted.frogbot.create({
      collection: chatsSlug,
      data: { agent: agentSlug, user: users[memberName].id as number },
      overrideAccess: true,
    });

    return chat.id;
  }

  it('runs a REST send as one job turn and answers with the same JSON shape', async () => {
    model.respond({ text: 'Hello from a job.' });

    const response = await post(`/agents/${agentSlug}`, { prompt: 'Hi' });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ status: 'completed', text: 'Hello from a job.' });
    expect(Object.keys(body).sort()).toEqual(
      ['authorizations', 'chatId', 'finishReason', 'status', 'text', 'usage'].sort(),
    );

    const [job] = await finishedJobs(1);

    expect(outcome(job)).toBe('finished');
    expect(Object.keys(job.input).sort()).toEqual(
      [
        'agent',
        'chatId',
        'clientTools',
        'context',
        'overrideAccess',
        'selection',
        'turnId',
        'user',
      ].sort(),
    );
    expect(job.input).toMatchObject({
      agent: agentSlug,
      chatId: body.chatId,
      user: { collection: usersSlug, id: users[memberName].id },
      overrideAccess: false,
      context: {},
    });
    expect(JSON.stringify(job.input)).not.toContain('JWT');
  });

  it('streams an event-stream send from its job, with the turn id', async () => {
    model.respond({ text: 'Streamed.' });

    const response = await post(
      `/agents/${agentSlug}`,
      { prompt: 'Hi' },
      { accept: 'text/event-stream' },
    );

    const chunks = (await response.text())
      .split('\n')
      .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
      .map((line) => JSON.parse(line.slice('data: '.length)) as Chunk);

    const turnId = response.headers.get('x-frogbot-turn-id');

    expect(chunks.find(({ type }) => type === 'data-turn')?.data?.turnId).toBe(turnId);
    expect(
      chunks
        .filter(({ type }) => type === 'text-delta')
        .map(({ delta }) => delta)
        .join(''),
    ).toBe('Streamed.');

    const [job] = await finishedJobs(1);

    expect(job.input.turnId).toBe(turnId);
  });

  it('answers ?wait=false with 202 and the turn id, and finishes the reply in its job', async () => {
    const gate = deferred();

    model.respond({ text: 'Later.', hold: gate.promise });

    const response = await post(`/agents/${agentSlug}?wait=false`, { prompt: 'Hi' });
    const body = (await response.json()) as { status: string; chatId: string; turnId: string };

    expect(response.status).toBe(202);
    expect(body).toEqual({ status: 'started', chatId: body.chatId, turnId: body.turnId });
    expect(response.headers.get('x-frogbot-turn-id')).toBe(body.turnId);
    await expect(turnState(body.chatId)).resolves.toBe('running');

    gate.resolve();

    const [job] = await finishedJobs(1);

    expect(outcome(job)).toBe('finished');
    expect(await assistantTexts(body.chatId)).toEqual(['Later.']);
  });

  async function startConversation() {
    model.respond({ text: 'First.' }, { text: 'Follow-up.' });

    const first = await post(`/agents/${agentSlug}`, { prompt: 'Hi' });
    const { chatId } = (await first.json()) as { chatId: number | string };

    await finishedJobs(1);

    return chatId;
  }

  it('runs a REST follow-up on an existing chat as a second job', async () => {
    const chatId = await startConversation();
    const response = await post(`/agents/${agentSlug}`, { chatId, prompt: 'Continue' });

    expect(await response.json()).toMatchObject({ status: 'completed', text: 'Follow-up.' });
    expect(await turnJobs()).toHaveLength(2);

    const jobs = await finishedJobs(2);

    expect(jobs.map(outcome)).toEqual(['finished', 'finished']);
  });

  it('starts a detached SDK follow-up on an existing chat without waiting for a commit', async () => {
    const chatId = await startConversation();
    const started = await booted.frogbot.agents[agentSlug].streamMessage({
      chatId,
      prompt: 'Continue',
      req: await memberReq(),
      wait: false,
    });

    expect(started).toMatchObject({ status: 'started' });
    expect(await turnJobs()).toHaveLength(2);

    await finishedJobs(2);

    expect(await assistantTexts(chatId)).toEqual(['First.', 'Follow-up.']);
  });

  it('keeps an agent with turn.job false in the request', async () => {
    model.respond({ text: 'Inline.' });

    const response = await post(`/agents/${inlineAgentSlug}`, { prompt: 'Hi' });

    expect(await response.json()).toMatchObject({ status: 'completed', text: 'Inline.' });
    expect(await turnJobs()).toEqual([]);
  });

  it('runs streamMessage and generate with a chatId as job turns', async () => {
    const agent = booted.frogbot.agents[agentSlug];
    const req = await memberReq();

    model.respond({ text: 'From streamMessage.' });

    const streamed = turnOf(
      await agent.streamMessage({ chatId: await newChat(), prompt: 'Hi', req }),
    );

    await streamed.persistence;

    expect(await streamed.text).toBe('From streamMessage.');

    model.respond({ text: 'From generate.' });

    const generated = await agent.generate({ chatId: await newChat(), prompt: 'Hi', req });

    expect(generated.text).toBe('From generate.');
    expect(generated.steps).toHaveLength(1);

    const gate = deferred();

    model.respond({ text: 'Not waited for.', hold: gate.promise });

    const started = await agent.streamMessage({
      chatId: await newChat(),
      prompt: 'Hi',
      req,
      wait: false,
    });

    expect(started).toMatchObject({ status: 'started', turnId: expect.any(String) });

    gate.resolve();

    const jobs = await finishedJobs(3);

    expect(jobs.map(outcome)).toEqual(['finished', 'finished', 'finished']);
  });

  it('runs a queued message as its own job turn once the first ends', async () => {
    const gate = deferred();

    model.respond({ text: 'First.', hold: gate.promise }, { text: 'Second.' });

    const first = await post(`/agents/${agentSlug}?wait=false`, { prompt: 'One' });
    const { chatId } = (await first.json()) as { chatId: string };

    const queued = await post(`/agents/${agentSlug}`, {
      prompt: 'Two',
      chatId,
      delivery: 'queue',
    });

    expect(queued.status).toBe(202);

    gate.resolve();

    const jobs = await finishedJobs(2);

    expect(jobs.map(outcome)).toEqual(['finished', 'finished']);
    expect(await assistantTexts(chatId)).toEqual(['First.', 'Second.']);
  });

  it('ends the job on an approval and runs the approved call in a new job from /settle', async () => {
    model.respond({
      toolCalls: [{ id: 'call-close', name: 'close_ticket', input: { ticket: 'T-1' } }],
    });

    const paused = (await (await post(`/agents/${agentSlug}`, { prompt: 'Close T-1' })).json()) as {
      status: string;
      chatId: string;
    };

    expect(paused.status).toBe('awaiting-input');

    const [awaiting] = await finishedJobs(1);

    expect(outcome(awaiting)).toBe('awaiting');

    model.respond({ text: 'Closed it.' });

    const settled = await post(`/agents/${agentSlug}/chats/${paused.chatId}/settle`, {
      toolCallId: 'call-close',
      approved: true,
    });

    expect(await settled.json()).toMatchObject({ status: 'completed', text: 'Closed it.' });

    const jobs = await finishedJobs(2);

    expect(outcome(jobs[1])).toBe('finished');
  });

  it('runs a job turn as its user, who sees only what they can read', async () => {
    const readNotes = { toolCalls: [{ id: 'call-notes', name: 'read_notes', input: {} }] };

    model.respond(readNotes, { text: 'Read.' }, readNotes, { text: 'Read.' });

    await post(`/agents/${agentSlug}`, { prompt: 'Notes?' }, { as: memberName });
    await post(`/agents/${agentSlug}`, { prompt: 'Notes?' }, { as: 'Guest' });

    const toolResults = model.requests
      .flatMap(({ messages }) => messages)
      .filter(({ role }) => role === 'tool')
      .map(({ content }) => JSON.stringify(content));

    expect(toolResults).toHaveLength(2);
    expect(toolResults[0]).toContain('Members only');
    expect(toolResults[1]).toContain('auth.forbidden');
    expect(toolResults[1]).not.toContain('Members only');
  });

  it('refuses a req.context that JSON cannot carry, naming the key, and frees the chat', async () => {
    const chatId = await newChat();

    await expect(
      booted.frogbot.agents[agentSlug].streamMessage({
        chatId,
        prompt: 'Hi',
        req: await memberReq({ at: new Date() }),
      }),
    ).rejects.toMatchObject({ code: 'turn.context-not-serializable', data: { key: 'at' } });

    await expect(turnState(chatId)).resolves.toBe('idle');
    expect(await turnJobs()).toEqual([]);
  });

  it('writes nothing from a job whose turn id is no longer the chat turn', async () => {
    const chatId = await newChat();
    const req = await booted.frogbot.createRequest({});
    const claim = await claimTurn({ req, chatId, from: 'idle' });

    const job = await booted.frogbot.jobs.queue({
      task: TURN_TASK_SLUG as never,
      input: {
        chatId,
        agent: agentSlug,
        turnId: 'stale-turn',
        user: { collection: usersSlug, id: users[memberName].id },
        overrideAccess: false,
        context: {},
        selection: {},
      },
      overrideAccess: true,
    });

    await booted.frogbot.jobs.runByID({ id: job.id, overrideAccess: true });

    const [done] = await finishedJobs(1);

    expect(outcome(done)).toBe('superseded');
    expect(model.requests).toEqual([]);
    expect(await assistantTexts(chatId)).toEqual([]);
    await expect(turnState(chatId)).resolves.toBe('running');
    expect(claim).toBeDefined();
  });

  it('ends a queued turn whose user was deleted with an error, and frees the chat', async () => {
    const chatId = await newChat();

    await runAsDeletedUser(chatId);

    const [done] = await finishedJobs(1);

    expect(outcome(done)).toBe('error');
    expect(model.requests).toEqual([]);
    await expect(turnState(chatId)).resolves.toBe('idle');
  });

  it('stops a job turn from POST /stop', async () => {
    const gate = deferred();

    model.respond({ text: 'Never finished.', hold: gate.promise });

    const started = (await (
      await post(`/agents/${agentSlug}?wait=false`, { prompt: 'Hi' })
    ).json()) as { chatId: string; turnId: string };

    const stopped = await post(`/agents/${agentSlug}/chats/${started.chatId}/stop`, {
      turnId: started.turnId,
    });

    expect(stopped.status).toBe(202);

    const [job] = await finishedJobs(1);

    gate.resolve();

    expect(outcome(job)).toBe('stopped');
    await expect(turnState(started.chatId)).resolves.toBe('idle');
    expect(await lastOutcome(started.chatId)).toBe('stopped');
  });

  it('saves a job turn stopped before it started as stopped', async () => {
    const chatId = await newChat();
    const claim = await claimTurn({
      req: await booted.frogbot.createRequest({}),
      chatId,
      from: 'idle',
    });

    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(chatId) } },
      data: { stopRequestedAt: new Date().toISOString() },
    });

    const job = await booted.frogbot.jobs.queue({
      task: TURN_TASK_SLUG as never,
      input: {
        chatId,
        agent: agentSlug,
        turnId: claim!.attempt,
        user: { collection: usersSlug, id: users[memberName].id },
        overrideAccess: false,
        context: {},
        selection: {},
      },
      overrideAccess: true,
    });

    await booted.frogbot.jobs.runByID({ id: job.id, overrideAccess: true });

    const [done] = await finishedJobs(1);

    expect(outcome(done)).toBe('stopped');
    expect(model.requests).toEqual([]);
    expect(await lastOutcome(chatId)).toBe('stopped');
  });

  it('keeps generate without a chatId in its caller', async () => {
    model.respond({ text: 'No chat.' });

    const result = await booted.frogbot.agents[agentSlug].generate({
      prompt: 'Hi',
      req: await memberReq(),
    });

    expect(result.text).toBe('No chat.');
    expect(await turnJobs()).toEqual([]);
  });

  it('logs an error part for a turn whose user was deleted, so followers see why it ended', async () => {
    const chatId = await newChat();

    await runAsDeletedUser(chatId);
    await finishedJobs(1);

    const { docs } = await booted.frogbot.find({
      collection: turnEventsSlug,
      where: { chat: { equals: String(chatId) } },
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    expect(docs.flatMap((doc) => (doc as { chunks: Chunk[] }).chunks)).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'turn.actor-not-found' }),
    );
  });

  it('keeps the claim and answers running when another runner took the job first', async () => {
    const jobs = booted.frogbot.jobs;
    const runByID = jobs.runByID.bind(jobs);

    vi.spyOn(jobs, 'runByID').mockImplementation(async (args) => {
      await booted.payload.db.updateOne({
        collection: 'payload-jobs',
        id: args.id,
        data: {
          processingUntil: new Date(Date.now() + 600_000).toISOString(),
          processingToken: 'another-runner',
        },
      });

      return runByID(args) as never;
    });

    const response = await post(`/agents/${agentSlug}`, { prompt: 'Hi' });
    const body = (await response.json()) as { status: string; chatId: string; turnId: string };

    expect(response.status).toBe(202);
    expect(body).toEqual({
      status: 'running',
      chatId: body.chatId,
      turnId: response.headers.get('x-frogbot-turn-id'),
    });
    await expect(turnState(body.chatId)).resolves.toBe('running');
    expect(await turnJobs()).toHaveLength(1);
  });

  it('cancels a job this server could not start, keeps it in the history, frees the chat and answers 503', async () => {
    vi.spyOn(booted.frogbot.jobs, 'runByID').mockResolvedValue(undefined as never);

    const response = await post(`/agents/${agentSlug}`, { prompt: 'Hi' });
    const body = (await response.json()) as { code: string };
    const { docs: chats } = await booted.frogbot.find({
      collection: chatsSlug,
      depth: 0,
      overrideAccess: true,
    });

    expect(response.status).toBe(503);
    expect(body.code).toBe('turn.not-started');
    expect(await turnJobs()).toEqual([
      expect.objectContaining({ hasError: true, error: { cancelled: true } }),
    ]);
    await expect(turnState(chats[0].id)).resolves.toBe('idle');
  });

  it('keeps the chat id on an event-stream send another runner took before its log opened', async () => {
    takeJobFirst();

    const response = await post(
      `/agents/${agentSlug}`,
      { prompt: 'Hi' },
      { accept: 'text/event-stream' },
    );

    const chatId = response.headers.get('x-frogbot-chat-id');

    expect(response.status).toBe(200);
    expect(chatId).toBeTruthy();
    await expect(turnState(chatId!)).resolves.toBe('running');
  });

  it('answers running when another runner already finished and deleted the job', async () => {
    const jobs = booted.frogbot.jobs;
    const runByID = jobs.runByID.bind(jobs);

    vi.spyOn(jobs, 'runByID').mockImplementation(async (args) => {
      await booted.payload.db.deleteOne({
        collection: 'payload-jobs',
        where: { id: { equals: args.id } },
      });

      return runByID(args) as never;
    });

    const response = await post(`/agents/${agentSlug}`, { prompt: 'Hi' });

    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ status: 'running', turnId: expect.any(String) });
  });

  function takeJobFirst() {
    const jobs = booted.frogbot.jobs;
    const runByID = jobs.runByID.bind(jobs);

    vi.spyOn(jobs, 'runByID').mockImplementation(async (args) => {
      await booted.payload.db.updateOne({
        collection: 'payload-jobs',
        id: args.id,
        data: {
          processingUntil: new Date(Date.now() + 600_000).toISOString(),
          processingToken: 'another-runner',
        },
      });

      return runByID(args) as never;
    });
  }

  async function runAsDeletedUser(chatId: number | string) {
    const claim = await claimTurn({
      req: await booted.frogbot.createRequest({}),
      chatId,
      from: 'idle',
    });

    const job = await booted.frogbot.jobs.queue({
      task: TURN_TASK_SLUG as never,
      input: {
        chatId,
        agent: agentSlug,
        turnId: claim!.attempt,
        user: { collection: usersSlug, id: await deletedUserId() },
        overrideAccess: false,
        context: {},
        selection: {},
      },
      overrideAccess: true,
    });

    await booted.frogbot.jobs.runByID({ id: job.id, overrideAccess: true });
  }

  async function deletedUserId() {
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'gone@frogbot.local', password, name: 'Gone' },
      overrideAccess: true,
    });

    await booted.frogbot.delete({ collection: usersSlug, id: user.id, overrideAccess: true });

    return user.id;
  }

  async function memberReq(context: Record<string, unknown> = {}) {
    return booted.frogbot.createRequest({
      user: { ...(await userDoc(memberName)), collection: usersSlug },
      context,
    });
  }

  async function userDoc(name: string) {
    return booted.frogbot.findByID({
      collection: usersSlug,
      id: users[name].id,
      depth: 0,
      overrideAccess: true,
    });
  }
});
