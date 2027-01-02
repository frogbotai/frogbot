import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { UIMessage, UIMessageChunk } from 'ai';
import {
  findTurnState,
  MAX_TURN_RESUMES,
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
import { agentSlug, messagesSlug, modelPort, turnEventsSlug, usersSlug } from '../shared.js';
import { work } from './tools.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const password = 'frogbot-int-password';
const turnsSlug = 'frogbot-chat-turns';
const interrupted = 'Interrupted before the tool call completed.';

type TurnJob = {
  id: number | string;
  input: { turnId: string; resume?: { from: string } };
  log?: Array<{ output?: { outcome?: string } | null }> | null;
  completedAt?: string | null;
  hasError?: boolean | null;
};

type TurnRow = {
  id: string;
  attempt: string;
  state: string;
  job?: string | null;
  resumes?: number | null;
};

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

describe('resuming job turns', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let headers: Record<string, string>;
  let release: Array<() => void>;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-job-turns-resume');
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

  afterEach(async () => {
    release.forEach((open) => open());
    work.openAll();

    await vi.waitFor(
      async () => {
        if (!(await turnJobs()).every((job) => job.completedAt || job.hasError)) {
          throw new Error('A job still runs.');
        }
      },
      { timeout: 10_000 },
    );

    model.reset();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function start(
    prompt: string,
    chatId?: string,
  ): Promise<{ chatId: string; turnId: string }> {
    const response = await fetch(`${booted.baseUrl}/api/agents/${agentSlug}?wait=false`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ prompt, chatId }),
    });

    expect(response.status).toBe(202);

    return (await response.json()) as { chatId: string; turnId: string };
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

  async function kill(chatId: string): Promise<TurnRow> {
    const running = await vi.waitFor(
      async () => {
        const row = await turnRow(chatId);

        expect(row.job).toBeTruthy();

        return row;
      },
      { timeout: 5_000 },
    );

    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(chatId) } },
      data: { leaseUntil: new Date(Date.now() - 1_000).toISOString() },
    });

    return running;
  }

  async function sweep() {
    await resumeExpiredTurns(await booted.frogbot.createRequest({}));
  }

  async function settled(chatId: string, jobs: number): Promise<TurnJob[]> {
    return vi.waitFor(
      async () => {
        const all = await turnJobs();

        expect(all).toHaveLength(jobs);
        expect(all.at(-1)?.completedAt).toBeTruthy();
        expect(await findTurnState({ req: await booted.frogbot.createRequest({}), chatId })).toBe(
          'idle',
        );

        return all;
      },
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

  async function logged(chatId: string): Promise<UIMessageChunk[]> {
    const { docs } = await booted.payload.db.find<{ chunks: UIMessageChunk[] }>({
      collection: turnEventsSlug,
      where: { chat: { equals: String(chatId) } },
      sort: 'seq',
      limit: 0,
    });

    return docs.flatMap(({ chunks }) => chunks);
  }

  function outcome(job: TurnJob | undefined) {
    return job?.log?.at(-1)?.output?.outcome;
  }

  function texts(message: UIMessage | undefined): string[] {
    return (message?.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : []));
  }

  function lastModelMessage(index: number) {
    return model.requests[index]?.messages.at(-1);
  }

  it('resumes a turn cut off mid model call and replies once', async () => {
    const hold = deferred();

    release.push(hold.resolve);
    model.respond({ text: 'Never sent.', hold: hold.promise }, { text: 'Done.' });

    const { chatId, turnId } = await start('Hi');

    await kill(chatId);
    await sweep();

    const [first, resumed] = await settled(chatId, 2);

    expect(resumed.input).toMatchObject({ resume: { from: turnId } });
    expect(outcome(resumed)).toBe('finished');
    expect(lastModelMessage(1)).toMatchObject({ role: 'user' });
    expect(JSON.stringify(lastModelMessage(1))).toContain(RESTART_NOTE);
    expect((await turnRow(chatId)).resumes).toBe(1);

    hold.resolve();

    await vi.waitFor(async () => expect((await turnJobs())[0]?.completedAt).toBeTruthy(), {
      timeout: 10_000,
    });

    const saved = await replies(chatId);

    expect(saved).toHaveLength(1);
    expect(texts(saved[0])).toEqual(['Done.']);
    expect(outcome((await turnJobs()).find(({ id }) => id === first.id))).toBe('interrupted');
    expect(
      (await logged(chatId)).flatMap((chunk) => (chunk.type === 'text-delta' ? [chunk.delta] : [])),
    ).toEqual(['Done.']);
  });

  it('keeps the restart note and completed tool result once when a resumed job overflows', async () => {
    const hold = deferred();

    release.push(hold.resolve);

    model.respond(
      { text: 'Ready.' },
      { toolCalls: [{ id: 'check', name: 'quick_lookup', input: { task: 'build' } }] },
      { text: 'Never sent.', hold: hold.promise },
      {
        error: {
          status: 400,
          body: { error: { code: 'context_length_exceeded', message: 'Too long.' } },
        },
      },
      { text: 'Done.' },
    );

    const { chatId } = await start('Earlier message.');

    await settled(chatId, 1);
    await start('Finish the work.', chatId);
    await vi.waitFor(() => expect(model.requests).toHaveLength(3), { timeout: 5_000 });
    await kill(chatId);
    await sweep();
    await settled(chatId, 3);
    hold.resolve();

    await vi.waitFor(async () => expect((await turnJobs())[1]?.completedAt).toBeTruthy(), {
      timeout: 10_000,
    });

    expect(model.requests).toHaveLength(5);
    expect(model.summaryRequests).toHaveLength(1);
    expect(JSON.stringify(lastModelMessage(3))).toContain(RESTART_NOTE);
    expect(JSON.stringify(lastModelMessage(4))).toContain(RESTART_NOTE);

    const retried = JSON.stringify(model.requests[4].messages);

    expect(retried).toContain('<conversation-checkpoint>');
    expect(retried.split(RESTART_NOTE)).toHaveLength(2);
    expect(retried.split('Found build.')).toHaveLength(2);
    expect(work.lookupCalls).toEqual(['build']);

    const saved = await replies(chatId);

    expect(saved).toHaveLength(2);
    expect(texts(saved[1])).toEqual(['Done.']);
    expect(JSON.stringify(saved)).not.toContain(RESTART_NOTE);
  });

  it('marks a call cut off mid-run interrupted and runs it once', async () => {
    model.respond(
      { toolCalls: [{ id: 'call-slow', name: 'slow_task', input: { task: 'backup' } }] },
      { text: 'The backup was interrupted.' },
    );

    const { chatId } = await start('Back up');

    await vi.waitFor(() => expect(work.slowCalls).toEqual(['backup']), { timeout: 5_000 });
    await kill(chatId);
    await sweep();
    await settled(chatId, 2);

    expect(JSON.stringify(model.requests[1]?.messages)).toContain(interrupted);
    expect(JSON.stringify(lastModelMessage(1))).toContain(RESTART_NOTE);

    work.slowGate.open();

    await vi.waitFor(
      async () => expect((await turnJobs()).every((job) => job.completedAt)).toBe(true),
      { timeout: 10_000 },
    );

    const [reply, ...others] = await replies(chatId);

    expect(others).toEqual([]);
    expect(work.slowCalls).toEqual(['backup']);
    expect(reply.parts.filter((part) => part.type === 'tool-slow_task')).toEqual([
      expect.objectContaining({
        toolCallId: 'call-slow',
        state: 'output-error',
        errorText: interrupted,
        toolMetadata: expect.objectContaining({ interrupted: true }),
      }),
    ]);
    expect(texts(reply)).toEqual(['The backup was interrupted.']);

    const chunks = await logged(chatId);

    expect(chunks.filter((chunk) => chunk.type === 'tool-input-available')).toHaveLength(1);
    expect(chunks.filter((chunk) => chunk.type === 'tool-output-error')).toHaveLength(1);
  });

  it('runs a resumable call again with the same call id, so it reconnects', async () => {
    model.respond(
      { toolCalls: [{ id: 'call-cmd', name: 'run_command', input: { command: 'pnpm test' } }] },
      { text: 'Tests passed.' },
    );

    const { chatId } = await start('Run the tests');

    await vi.waitFor(() => expect(work.commandCalls).toEqual(['call-cmd']), { timeout: 5_000 });
    await kill(chatId);
    await sweep();

    await vi.waitFor(() => expect(work.commandCalls).toEqual(['call-cmd', 'call-cmd']), {
      timeout: 5_000,
    });

    work.commandGate.open();
    await settled(chatId, 2);

    expect(work.commandRuns.size).toBe(1);

    const [reply, ...others] = await replies(chatId);

    expect(others).toEqual([]);
    expect(reply.parts.filter((part) => part.type === 'tool-run_command')).toEqual([
      expect.objectContaining({
        toolCallId: 'call-cmd',
        state: 'output-available',
        output: 'Ran pnpm test once.',
      }),
    ]);
    expect(texts(reply)).toEqual(['Tests passed.']);
    expect(JSON.stringify(model.requests[1]?.messages)).toContain('Ran pnpm test once.');
  });

  it('resumes at once when someone opens the chat stream', async () => {
    const hold = deferred();
    const resumed = deferred();

    release.push(hold.resolve, resumed.resolve);

    model.respond(
      { text: 'Never sent.', hold: hold.promise },
      { text: 'Back again.', hold: resumed.promise },
    );

    const { chatId } = await start('Hi');

    await kill(chatId);

    const response = await fetch(
      `${booted.baseUrl}/api/agents/${agentSlug}/chats/${chatId}/stream`,
      {
        headers,
      },
    );

    expect(response.status).toBe(200);

    resumed.resolve();

    expect((await response.text()).match(/Back again\./g)).toHaveLength(1);

    await settled(chatId, 2);

    expect(texts((await replies(chatId))[0])).toEqual(['Back again.']);
  });

  it('ends a turn that resumed too often with an error part', async () => {
    const hold = deferred();

    release.push(hold.resolve);
    model.respond({ text: 'Never sent.', hold: hold.promise });

    const { chatId } = await start('Hi');

    await kill(chatId);

    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(chatId) } },
      data: { resumes: MAX_TURN_RESUMES },
    });

    await sweep();

    const [, ended] = await settled(chatId, 2);

    expect(outcome(ended)).toBe('error');
    expect(model.requests).toHaveLength(1);
    expect(await logged(chatId)).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'turn.resume-limit' }),
    );
  });

  it('does not resume a turn someone stopped', async () => {
    const hold = deferred();

    release.push(hold.resolve);
    model.respond({ text: 'Never sent.', hold: hold.promise });

    const { chatId } = await start('Hi');

    await kill(chatId);

    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(chatId) } },
      data: { stopRequestedAt: new Date().toISOString() },
    });

    await sweep();

    expect(await findTurnState({ req: await booted.frogbot.createRequest({}), chatId })).toBe(
      'idle',
    );
    expect(await turnJobs()).toHaveLength(1);
  });

  it('knows a call started even when the reply log lost it, and runs it once', async () => {
    const create = booted.frogbot.create.bind(booted.frogbot);
    const events = vi.spyOn(booted.frogbot, 'create').mockImplementation(async (args) => {
      if (args.collection === turnEventsSlug && work.slowCalls.length + model.requests.length > 0) {
        throw new Error('The log is down.');
      }

      return create(args);
    });

    model.respond(
      { toolCalls: [{ id: 'call-slow', name: 'slow_task', input: { task: 'backup' } }] },
      { text: 'The backup was interrupted.' },
    );

    const { chatId } = await start('Back up');

    await vi.waitFor(() => expect(work.slowCalls).toEqual(['backup']), { timeout: 5_000 });
    await kill(chatId);
    events.mockRestore();
    await sweep();
    await settled(chatId, 2);

    expect(work.slowCalls).toEqual(['backup']);
    expect(JSON.stringify(model.requests[1]?.messages)).toContain(interrupted);

    const [reply, ...others] = await replies(chatId);

    expect(others).toEqual([]);
    expect(reply.parts.filter((part) => part.type === 'tool-slow_task')).toEqual([
      expect.objectContaining({
        toolCallId: 'call-slow',
        state: 'output-error',
        input: { task: 'backup' },
        errorText: interrupted,
      }),
    ]);
    expect(texts(reply)).toEqual(['The backup was interrupted.']);
  });

  it('writes a batch of the reply log again after one failed write', async () => {
    const create = booted.frogbot.create.bind(booted.frogbot);
    let failed = false;
    const events = vi.spyOn(booted.frogbot, 'create').mockImplementation(async (args) => {
      if (!failed && args.collection === turnEventsSlug && model.requests.length > 0) {
        failed = true;
        throw new Error('The log is down.');
      }

      return create(args);
    });

    model.respond(
      { toolCalls: [{ id: 'call-quick', name: 'quick_lookup', input: { task: 'notes' } }] },
      { text: 'Done.' },
    );

    const { chatId } = await start('Look it up');

    await settled(chatId, 1);
    events.mockRestore();

    expect(failed).toBe(true);
    expect((await logged(chatId)).map(({ type }) => type)).toEqual(
      expect.arrayContaining(['tool-input-available', 'tool-output-available', 'finish']),
    );
  });

  it('resumes on the next sweep when the first could not queue the job', async () => {
    const hold = deferred();

    release.push(hold.resolve);
    model.respond({ text: 'Never sent.', hold: hold.promise }, { text: 'Done.' });

    const { chatId, turnId } = await start('Hi');

    await kill(chatId);

    const queue = vi
      .spyOn(booted.frogbot.jobs, 'queue')
      .mockRejectedValueOnce(new Error('The queue is down.'));

    await sweep();

    expect(queue).toHaveBeenCalledTimes(1);
    expect(await turnRow(chatId)).toMatchObject({ state: 'running', attempt: turnId, resumes: 0 });

    queue.mockRestore();
    await sweep();
    await settled(chatId, 2);

    expect((await turnRow(chatId)).resumes).toBe(1);
    expect((await replies(chatId)).map(texts)).toEqual([['Done.']]);
  });

  it('keeps the job of a turn that still has to resume', async () => {
    const hold = deferred();

    release.push(hold.resolve);
    model.respond({ text: 'Never sent.', hold: hold.promise }, { text: 'Done.' });

    const { chatId } = await start('Hi');
    const { job } = await kill(chatId);

    await booted.payload.db.updateOne({
      collection: 'payload-jobs',
      id: job!,
      data: { processingUntil: new Date(Date.now() - 1_000).toISOString() },
    });

    await booted.frogbot.jobs.runByID({ id: job!, overrideAccess: true });

    expect((await turnJobs())[0]?.completedAt).toBeFalsy();

    await sweep();

    await vi.waitFor(async () => expect((await replies(chatId)).map(texts)).toEqual([['Done.']]), {
      timeout: 10_000,
    });

    hold.resolve();
  });
});
