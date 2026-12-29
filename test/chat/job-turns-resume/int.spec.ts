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
    work.slowGate.open();
    work.commandGate.open();

    await vi.waitFor(
      async () => {
        if (!(await turnJobs()).every((job) => job.completedAt)) {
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

  async function start(prompt: string): Promise<{ chatId: string; turnId: string }> {
    const response = await fetch(`${booted.baseUrl}/api/agents/${agentSlug}?wait=false`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ prompt }),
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
});
