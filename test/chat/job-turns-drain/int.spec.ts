import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { UIMessage, UIMessageChunk } from 'ai';
import {
  drainTurns,
  findTurnState,
  MAX_TURN_RESUMES,
  resetTurnDrain,
  RESTART_NOTE,
  resumeExpiredTurns,
  TURN_TASK_SLUG,
} from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../../__helpers/shared/StubChatModel';
import { work } from '../job-turns-resume/tools.js';
import { agentSlug, messagesSlug, modelPort, turnEventsSlug, usersSlug } from '../shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const password = 'frogbot-int-password';
const turnsSlug = 'frogbot-chat-turns';

type TurnJob = {
  id: number | string;
  input: { turnId: string; resume?: { from: string } };
  completedAt?: string | null;
  hasError?: boolean | null;
};

type TurnRow = {
  id: string;
  attempt: string;
  state: string;
  job?: string | null;
  leaseUntil?: string | null;
  resumes?: number | null;
};

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

describe('draining job turns', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let headers: Record<string, string>;
  let release: Array<() => void>;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-job-turns-drain');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    await booted.payload.db.deleteMany({ collection: 'payload-jobs', where: {} });
    work.reset();
    release = [];

    const email = 'member@frogbot.local';

    await booted.frogbot.create({
      collection: usersSlug,
      data: { email, password, name: 'Member' },
      overrideAccess: true,
    });

    const login = await booted.restClient.post<{ token: string }>(`/api/${usersSlug}/login`, {
      email,
      password,
    });

    headers = { Authorization: `JWT ${login.body.token}` };
  });

  afterEach(() => {
    resetTurnDrain();
    release.forEach((open) => open());
    work.slowGate.open();
    work.commandGate.open();
    model.reset();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function start(prompt: string): Promise<{ chatId: string; turnId: string }> {
    const response = await fetch(`${booted.baseUrl}/api/agents/${agentSlug}?wait=false`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ prompt }),
    });

    expect(response.status).toBe(202);

    return (await response.json()) as { chatId: string; turnId: string };
  }

  async function send(body: Record<string, unknown>): Promise<Response> {
    return fetch(`${booted.baseUrl}/api/agents/${agentSlug}`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  async function stop(chatId: string, turnId: string): Promise<Response> {
    return fetch(`${booted.baseUrl}/api/agents/${agentSlug}/chats/${chatId}/stop`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ turnId }),
    });
  }

  async function sweep(): Promise<number> {
    return resumeExpiredTurns(await booted.frogbot.createRequest({}));
  }

  async function logged(chatId: string): Promise<UIMessageChunk[]> {
    const { docs } = await booted.payload.db.find<{ chunks: UIMessageChunk[] }>({
      collection: turnEventsSlug,
      where: { chat: { equals: String(chatId) } },
      sort: 'seq',
      limit: 0,
    });

    return docs.flatMap(({ chunks }) => chunks);
  }

  async function turnRow(chatId: string): Promise<TurnRow> {
    const row = await booted.payload.db.findOne<TurnRow>({
      collection: turnsSlug,
      where: { id: { equals: String(chatId) } },
    });

    if (!row) throw new Error(`Chat ${chatId} has no turn row.`);

    return row;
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

  async function running(chatId: string): Promise<TurnRow> {
    return vi.waitFor(
      async () => {
        const row = await turnRow(chatId);

        expect(row.job).toBeTruthy();

        return row;
      },
      { timeout: 5_000 },
    );
  }

  async function idle(chatId: string): Promise<void> {
    await vi.waitFor(
      async () =>
        expect(await findTurnState({ req: await booted.frogbot.createRequest({}), chatId })).toBe(
          'idle',
        ),
      { timeout: 10_000 },
    );
  }

  async function replies(chatId: string): Promise<UIMessage[]> {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId }, role: { equals: 'assistant' } },
      sort: 'createdAt',
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return docs;
  }

  async function loggedText(chatId: string): Promise<string[]> {
    const { docs } = await booted.payload.db.find<{ chunks: UIMessageChunk[] }>({
      collection: turnEventsSlug,
      where: { chat: { equals: String(chatId) } },
      sort: 'seq',
      limit: 0,
    });

    return docs
      .flatMap(({ chunks }) => chunks)
      .flatMap((chunk) => (chunk.type === 'text-delta' ? [chunk.delta] : []));
  }

  function texts(message: UIMessage | undefined): string[] {
    return (message?.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : []));
  }

  it('waits for a turn that ends within the window', async () => {
    const hold = deferred();

    model.respond({ text: 'Done.', hold: hold.promise });

    const { chatId } = await start('Hi');

    await running(chatId);

    const drained = drainTurns({ window: 10_000 });

    setTimeout(hold.resolve, 300);
    await drained;

    expect((await turnRow(chatId)).state).toBe('idle');
    expect(texts((await replies(chatId))[0])).toEqual(['Done.']);
  });

  it('hands over a turn that outlasts the window, and another runner finishes it once', async () => {
    const hold = deferred();

    release.push(hold.resolve);
    model.respond({ text: 'Never sent.', hold: hold.promise }, { text: 'Done.' });

    const { chatId } = await start('Hi');
    const before = await running(chatId);

    await drainTurns({ window: 200 });

    const handed = await turnRow(chatId);

    expect(handed).toMatchObject({ state: 'running', attempt: before.attempt, job: before.job });
    expect(new Date(handed.leaseUntil!).getTime()).toBeLessThanOrEqual(Date.now());
    expect(await findTurnState({ req: await booted.frogbot.createRequest({}), chatId })).toBe(
      'running',
    );
    expect(
      (await turnJobs()).map(({ id, completedAt }) => ({ id: String(id), completedAt })),
    ).toEqual([{ id: before.job, completedAt: null }]);

    resetTurnDrain();
    await resumeExpiredTurns(await booted.frogbot.createRequest({}));
    await idle(chatId);

    const saved = await replies(chatId);

    expect(saved).toHaveLength(1);
    expect(texts(saved[0])).toEqual(['Done.']);
    expect(await loggedText(chatId)).toEqual(['Done.']);
    expect(model.requests).toHaveLength(2);
  });

  it('keeps a call cut off by the handover for the resume, which runs it once', async () => {
    model.respond(
      { toolCalls: [{ id: 'call-run', name: 'run_command', input: { command: 'deploy' } }] },
      { text: 'Deployed.' },
    );

    const { chatId } = await start('Deploy');

    await vi.waitFor(() => expect(work.commandCalls).toEqual(['call-run']), { timeout: 5_000 });
    await drainTurns({ window: 200 });

    resetTurnDrain();
    await resumeExpiredTurns(await booted.frogbot.createRequest({}));
    work.commandGate.open();
    await idle(chatId);

    const saved = await replies(chatId);

    expect(work.commandCalls).toEqual(['call-run', 'call-run']);
    expect(work.commandRuns.size).toBe(1);
    expect(saved).toHaveLength(1);
    expect(JSON.stringify(saved[0])).toContain('Ran deploy once.');
    expect(texts(saved[0])).toEqual(['Deployed.']);
  });

  it('queues a send that arrives while draining for another runner', async () => {
    model.respond({ text: 'Done.' });

    await drainTurns();

    const { chatId } = await start('Hi');
    const handed = await turnRow(chatId);

    expect(handed.state).toBe('running');
    expect(handed.job).toBeTruthy();
    expect(model.requests).toHaveLength(0);

    resetTurnDrain();
    await resumeExpiredTurns(await booted.frogbot.createRequest({}));
    await idle(chatId);

    expect(texts((await replies(chatId))[0])).toEqual(['Done.']);
    expect(model.requests).toHaveLength(1);
    expect(JSON.stringify(model.requests[0])).not.toContain(RESTART_NOTE);
    expect((await turnRow(chatId)).resumes).toBe(1);
  });

  it('answers a send queued while draining when another server runs its job before the sweep', async () => {
    model.respond({ text: 'Done.' });

    await drainTurns();

    const { chatId } = await start('Hi');

    expect((await turnRow(chatId)).job).toBeTruthy();

    resetTurnDrain();
    await booted.payload.jobs.run({ queue: 'frogbot', overrideAccess: true });
    await sweep();
    await idle(chatId);

    expect(texts((await replies(chatId))[0])).toEqual(['Done.']);
    expect(model.requests).toHaveLength(1);
    expect(JSON.stringify(model.requests[0])).not.toContain(RESTART_NOTE);
  });

  it('ends a turn that never started on the claim past the resume cap', async () => {
    model.respond({ text: 'Should not run.' });

    await drainTurns();

    const { chatId } = await start('Hi');

    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(chatId) } },
      data: { resumes: MAX_TURN_RESUMES },
    });

    resetTurnDrain();
    await sweep();
    await idle(chatId);

    expect(model.requests).toHaveLength(0);
    expect(await logged(chatId)).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'turn.resume-limit' }),
    );
  });

  it('hands over a queued message promoted while draining', async () => {
    const hold = deferred();

    release.push(hold.resolve);
    model.respond({ text: 'First.', hold: hold.promise }, { text: 'Second.' });

    const { chatId } = await start('One');

    await running(chatId);

    const drained = drainTurns({ window: 10_000 });
    const queued = await send({ prompt: 'Two', chatId, delivery: 'queue' });

    expect(queued.status).toBe(202);

    hold.resolve();
    await drained;

    const { docs } = await booted.payload.db.find<{ status?: string }>({
      collection: messagesSlug,
      where: { chat: { equals: String(chatId) }, role: { equals: 'user' } },
      sort: 'createdAt',
      limit: 0,
    });

    expect(docs.map(({ status }) => status)).not.toContain('queued');
    expect((await turnRow(chatId)).state).toBe('running');

    resetTurnDrain();
    await sweep();
    await idle(chatId);

    expect((await replies(chatId)).map(texts)).toEqual([['First.'], ['Second.']]);
  });

  it('stops a send handed over before it started, so it never runs', async () => {
    model.respond({ text: 'Never sent.' });
    await drainTurns();

    const { chatId, turnId } = await start('Hi');

    expect((await stop(chatId, turnId)).status).toBe(202);
    expect(await turnRow(chatId)).toMatchObject({ state: 'idle' });

    resetTurnDrain();
    await sweep();
    await idle(chatId);
    await booted.frogbot.jobs.run({ queue: 'frogbot', overrideAccess: true });

    expect(model.requests).toHaveLength(0);
    expect(await replies(chatId)).toEqual([]);
  });

  it('stops a turn handed over mid-call and keeps the cut call interrupted', async () => {
    model.respond(
      { toolCalls: [{ id: 'call-slow', name: 'slow_task', input: { task: 'backup' } }] },
      { text: 'Never sent.' },
    );

    const { chatId, turnId } = await start('Back up');

    await vi.waitFor(() => expect(work.slowCalls).toEqual(['backup']), { timeout: 5_000 });
    await drainTurns({ window: 50 });

    expect((await stop(chatId, turnId)).status).toBe(202);

    resetTurnDrain();
    await sweep();
    await idle(chatId);

    expect(model.requests).toHaveLength(1);
    expect(work.slowCalls).toEqual(['backup']);
    expect((await replies(chatId))[0]?.parts).toContainEqual(
      expect.objectContaining({ toolCallId: 'call-slow', state: 'output-error' }),
    );
  });

  it('stops the resumed turn for a Stop that names the turn it continues', async () => {
    const first = deferred();
    const second = deferred();

    release.push(first.resolve, second.resolve);

    model.respond(
      { text: 'Never sent.', hold: first.promise },
      { text: 'Never sent.', hold: second.promise },
    );

    const { chatId, turnId } = await start('Hi');

    await running(chatId);
    await drainTurns({ window: 50 });
    resetTurnDrain();
    await sweep();
    await vi.waitFor(() => expect(model.requests).toHaveLength(2), { timeout: 5_000 });

    expect((await stop(chatId, turnId)).status).toBe(202);

    await idle(chatId);

    expect((await replies(chatId)).flatMap(texts)).toEqual([]);
  });

  it.each([1, 2, 3])('never replies when Stop races the resume (%i)', async () => {
    const hold = deferred();

    release.push(hold.resolve);
    model.respond({ text: 'Never sent.', hold: hold.promise });
    await drainTurns();

    const { chatId, turnId } = await start('Hi');

    resetTurnDrain();

    const [stopped] = await Promise.all([stop(chatId, turnId), sweep(), sweep()]);

    expect(stopped.status).toBe(202);

    await idle(chatId);

    expect((await replies(chatId)).flatMap(texts)).toEqual([]);
  });
});
