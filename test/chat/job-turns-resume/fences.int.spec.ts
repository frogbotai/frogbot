import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { UIMessage, UIMessageChunk } from 'ai';
import { findTurnState, MAX_TURN_RESUMES, resumeExpiredTurns, TURN_TASK_SLUG } from 'frogbot/test';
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

type TurnJob = { id: number | string; completedAt?: string | null };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

describe('resuming job turns: what a cut-off runner leaves', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let headers: Record<string, string>;
  let release: Array<() => void>;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-job-turns-resume-fences');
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
        if (!(await turnJobs()).every((job) => job.completedAt)) {
          throw new Error('A job still runs.');
        }
      },
      { timeout: 15_000 },
    );

    model.reset();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function send(body: Record<string, unknown>, query = ''): Promise<Response> {
    return fetch(`${booted.baseUrl}/api/agents/${agentSlug}${query}`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  async function start(prompt: string): Promise<string> {
    const response = await send({ prompt }, '?wait=false');

    expect(response.status).toBe(202);

    return ((await response.json()) as { chatId: string }).chatId;
  }

  async function setRow(chatId: string, data: Record<string, unknown>): Promise<void> {
    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(chatId) } },
      data,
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

  async function kill(chatId: string): Promise<void> {
    await vi.waitFor(
      async () => {
        const row = await booted.payload.db.findOne<{ id: string; job?: string | null }>({
          collection: turnsSlug,
          where: { id: { equals: String(chatId) } },
        });

        expect(row?.job).toBeTruthy();
      },
      { timeout: 5_000 },
    );

    await setRow(chatId, { leaseUntil: new Date(Date.now() - 1_000).toISOString() });
  }

  async function sweep(): Promise<void> {
    await resumeExpiredTurns(await booted.frogbot.createRequest({}));
  }

  async function jobDone(index: number): Promise<void> {
    await vi.waitFor(async () => expect((await turnJobs())[index]?.completedAt).toBeTruthy(), {
      timeout: 10_000,
    });
  }

  async function settled(chatId: string, jobs: number): Promise<void> {
    await vi.waitFor(
      async () => {
        const all = await turnJobs();

        expect(all).toHaveLength(jobs);
        expect(all.at(-1)?.completedAt).toBeTruthy();
        expect(await findTurnState({ req: await booted.frogbot.createRequest({}), chatId })).toBe(
          'idle',
        );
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

  function texts(message: UIMessage): string[] {
    return message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : []));
  }

  it('never runs a resumable call that needs approval and was cut off before anyone approved it', async () => {
    model.respond(
      { toolCalls: [{ id: 'call-deploy', name: 'deploy_command', input: { command: 'prod' } }] },
      { text: 'Deployed.' },
      { text: 'Deployed.' },
    );

    const chatId = await start('Deploy prod');

    await vi.waitFor(
      async () => {
        expect(work.approvalChecks).toBe(1);
        expect((await logged(chatId)).map(({ type }) => type)).toContain('tool-input-available');
      },
      { timeout: 5_000 },
    );

    await kill(chatId);
    await sweep();
    await jobDone(1);

    expect(work.deployCalls).toEqual([]);
  });

  it('keeps a step whose end was logged but not yet saved, so its calls never run again', async () => {
    const held = deferred();

    release.push(held.resolve);
    work.blockNextReplySave = true;

    model.respond(
      { toolCalls: [{ id: 'call-look', name: 'quick_lookup', input: { task: 'a' } }] },
      { text: 'Found it.', hold: held.promise },
      { text: 'Found it.' },
    );

    const chatId = await start('Look up a');

    await vi.waitFor(
      async () => {
        expect(work.saveBlocked).toBe(true);
        expect((await logged(chatId)).map(({ type }) => type)).toContain('finish-step');
      },
      { timeout: 5_000 },
    );

    await kill(chatId);
    await sweep();
    held.resolve();
    await jobDone(1);

    expect(work.lookupCalls).toEqual(['a']);
    expect(JSON.stringify(model.requests.at(-1)?.messages)).toContain('Found a.');
    expect(
      (await replies(chatId)).flatMap((reply) =>
        reply.parts.filter((part) => part.type === 'tool-quick_lookup'),
      ),
    ).toEqual([expect.objectContaining({ toolCallId: 'call-look', state: 'output-available' })]);
  });

  it('drops the save a cut-off runner had in flight when another server resumed its turn', async () => {
    work.blockNextReplySave = true;
    model.respond({ text: 'Old reply.' }, { text: 'New reply.' });

    const chatId = await start('Hi');

    await vi.waitFor(() => expect(work.saveBlocked).toBe(true), { timeout: 5_000 });
    await kill(chatId);
    await sweep();
    await settled(chatId, 2);

    const before = (await replies(chatId)).map(texts);

    expect(before.flat()).toContain('New reply.');

    work.saveGate.open();
    await jobDone(0);

    expect((await replies(chatId)).map(texts)).toEqual(before);
  });

  it.each([
    { ending: 'at the resume limit', resumes: MAX_TURN_RESUMES },
    { ending: 'after an ordinary resume', resumes: 0 },
  ])('runs a queued message when a resumed turn ends $ending', async ({ resumes }) => {
    const hold = deferred();

    release.push(hold.resolve);

    model.respond(
      { text: 'Never sent.', hold: hold.promise },
      ...(resumes === 0 ? [{ text: 'First.' }] : []),
      { text: 'Second.' },
    );

    const chatId = await start('One');

    await kill(chatId);
    await setRow(chatId, { leaseUntil: new Date(Date.now() + 60_000).toISOString() });

    const queued = await send({ prompt: 'Two', chatId, delivery: 'queue' });

    expect(queued.status).toBe(202);
    expect(await queued.json()).toMatchObject({ status: 'queued' });

    await setRow(chatId, { leaseUntil: new Date(Date.now() - 1_000).toISOString(), resumes });
    await sweep();

    await vi.waitFor(
      async () => expect((await replies(chatId)).flatMap(texts)).toContain('Second.'),
      { timeout: 10_000 },
    );
  });
});
