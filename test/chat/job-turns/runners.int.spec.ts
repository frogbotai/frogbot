import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { commitTransaction, initTransaction, killTransaction } from 'frogbot';
import { findTurnState, TURN_TASK_SLUG } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../../__helpers/shared/StubChatModel';
import { agentSlug, chatsSlug, memberName, messagesSlug, modelPort, usersSlug } from '../shared.js';
import { inlineAgentSlug } from './config.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const password = 'frogbot-int-password';

type TurnJob = { id: number | string };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

describe('job turns and their runners', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let member: { id: number | string; headers: Record<string, string> };

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-job-turn-runners');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    await booted.payload.db.deleteMany({ collection: 'payload-jobs', where: {} });

    const email = 'member@frogbot.local';
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email, password, name: memberName },
      overrideAccess: true,
    });

    const login = await booted.restClient.post<{ token: string }>(`/api/${usersSlug}/login`, {
      email,
      password,
    });

    member = { id: user.id, headers: { Authorization: `JWT ${login.body.token}` } };
  });

  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();

    model.reset();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  function post(route: string, body: unknown, init: RequestInit = {}) {
    return fetch(`${booted.baseUrl}/api${route}`, {
      ...init,
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...member.headers,
        ...(init.headers as Record<string, string> | undefined),
      },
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

  async function memberDoc() {
    return booted.frogbot.findByID({
      collection: usersSlug,
      id: member.id,
      depth: 0,
      overrideAccess: true,
    });
  }

  it('runs a turn once when its job is claimed a second time while the turn runs', async () => {
    const gate = deferred();

    model.respond({ text: 'First run.', hold: gate.promise }, { text: 'Second run.' });

    const started = (await (
      await post(`/agents/${agentSlug}?wait=false`, { prompt: 'Hi' })
    ).json()) as { chatId: string };

    await vi.waitFor(() => expect(model.requests).toHaveLength(1), { timeout: 10_000 });

    const [job] = await turnJobs();

    await booted.payload.db.updateOne({
      collection: 'payload-jobs',
      id: job.id,
      data: { processingUntil: null, processingToken: null },
    });

    await booted.frogbot.jobs.runByID({ id: job.id, overrideAccess: true });

    gate.resolve();

    await vi.waitFor(async () => expect(await turnState(started.chatId)).toBe('idle'), {
      timeout: 10_000,
    });

    expect(model.requests).toHaveLength(1);
    expect(await assistantTexts(started.chatId)).toEqual(['First run.']);
  });

  it('streams in-process when this process autoRun claims the job before runByID', async () => {
    const jobs = booted.frogbot.jobs;
    const runByID = jobs.runByID.bind(jobs);
    const frogbot = booted.frogbot;
    const createRequest = frogbot.createRequest.bind(frogbot);
    const gate = deferred();
    const entered = deferred();
    let armed = false;
    let tick: Promise<unknown> | undefined;

    vi.spyOn(frogbot, 'createRequest').mockImplementation(async (args) => {
      if (armed) {
        armed = false;
        entered.resolve();
        await gate.promise;
      }

      return createRequest(args);
    });

    vi.spyOn(jobs, 'runByID').mockImplementation(async (args) => {
      armed = true;
      tick = jobs.run({ queue: 'frogbot', overrideAccess: true });
      await entered.promise;

      setTimeout(gate.resolve, 300);

      return runByID(args) as never;
    });

    model.respond({ text: 'Here.' });

    const response = await post(`/agents/${agentSlug}`, { prompt: 'Hi' });
    const body = (await response.json()) as { status: string; text?: string };

    await tick;

    expect({ status: response.status, body }).toMatchObject({
      status: 200,
      body: { status: 'completed', text: 'Here.' },
    });
    expect(model.requests).toHaveLength(1);
  });

  async function ownClaim(id: number | string, ms = 60_000) {
    await booted.payload.db.updateJobs({
      data: {
        processingToken: `own-${Date.now()}`,
        processingUntil: new Date(Date.now() + ms).toISOString(),
      },
      where: { id: { equals: id } },
      returning: false,
    });
  }

  it('waits for this process runner that holds the lease, then answers with the reply', async () => {
    const jobs = booted.frogbot.jobs;
    const runByID = jobs.runByID.bind(jobs);

    vi.spyOn(jobs, 'runByID').mockImplementation(async (args) => {
      await ownClaim(args.id);

      setTimeout(() => {
        void booted.payload.db
          .updateOne({
            collection: 'payload-jobs',
            id: args.id,
            data: { processingUntil: null, processingToken: null },
          })
          .then(() => runByID(args));
      }, 300);

      return undefined as never;
    });

    model.respond({ text: 'Here.' });

    const response = await post(`/agents/${agentSlug}`, { prompt: 'Hi' });

    expect({ status: response.status, body: await response.json() }).toMatchObject({
      status: 200,
      body: { status: 'completed', text: 'Here.' },
    });
  });

  it('runs the frogbot queue, so a turn job runByID did not start is still picked up', async () => {
    const autoRun = booted.payload.config.jobs.autoRun;
    const entries = typeof autoRun === 'function' ? await autoRun(booted.payload) : (autoRun ?? []);

    expect(entries.map(({ queue }) => queue)).toContain('frogbot');
  });

  it.each([
    ['a job agent', agentSlug],
    ['an agent with turn.job false', inlineAgentSlug],
  ])(
    "stops a custom-strategy user's JSON send on %s when the client disconnects",
    async (_label, slug) => {
      const user = await memberDoc();
      const strategy = {
        name: 'test-key',
        authenticate: ({ headers }: { headers: Headers }) =>
          Promise.resolve(
            headers.get('x-test-key') === 'member'
              ? { user: { ...user, collection: usersSlug, _strategy: 'test-key' } }
              : { user: null },
          ),
      };

      booted.payload.authStrategies.unshift(strategy);

      cleanups.push(() => {
        booted.payload.authStrategies.splice(booted.payload.authStrategies.indexOf(strategy), 1);
      });

      const gate = deferred();
      const controller = new AbortController();

      model.respond({ text: 'Too late.', hold: gate.promise });

      const response = post(
        `/agents/${slug}`,
        { prompt: 'Hi' },
        { headers: { 'x-test-key': 'member' }, signal: controller.signal },
      ).catch(() => undefined);

      await vi.waitFor(() => expect(model.requests).toHaveLength(1), { timeout: 10_000 });

      const { docs: chats } = await booted.frogbot.find({
        collection: chatsSlug,
        depth: 0,
        overrideAccess: true,
      });

      controller.abort();
      await response;

      const stopped = await vi
        .waitFor(async () => expect(await turnState(chats[0].id)).toBe('idle'), {
          timeout: 5_000,
        })
        .then(
          () => true,
          () => false,
        );

      gate.resolve();

      expect(await turnJobs()).toEqual([]);
      expect(stopped).toBe(true);
    },
  );

  it.each([
    ['a job agent', agentSlug],
    ['an agent with turn.job false', inlineAgentSlug],
  ] as const)(
    'starts a wait: false turn on %s whose req is inside a transaction',
    async (_label, slug) => {
      const chat = await booted.frogbot.create({
        collection: chatsSlug,
        data: { agent: slug, user: member.id as number },
        overrideAccess: true,
      });

      const req = await booted.frogbot.createRequest({
        user: { ...(await memberDoc()), collection: usersSlug },
      });

      const owns = await initTransaction(req);

      cleanups.push(async () => {
        if (owns && req.transactionID) await killTransaction(req);
      });

      model.respond({ text: 'In a transaction.' });

      const result = await booted.frogbot.agents[slug as typeof agentSlug].streamMessage({
        chatId: chat.id,
        prompt: 'Hi',
        req,
        wait: false,
      });

      await commitTransaction(req);

      expect(result).toMatchObject({ status: 'started' });

      await vi.waitFor(
        async () => expect(await assistantTexts(chat.id)).toEqual(['In a transaction.']),
        { timeout: 10_000 },
      );
    },
  );

  it('answers the send when its runner fails before the turn starts', async () => {
    const { frogbot } = booted;
    const findByID = frogbot.findByID.bind(frogbot);
    const runByID = frogbot.jobs.runByID.bind(frogbot.jobs);
    let failNext = false;

    vi.spyOn(frogbot.jobs, 'runByID').mockImplementationOnce((args) => {
      failNext = true;

      return runByID(args);
    });

    vi.spyOn(frogbot, 'findByID').mockImplementation(async (args) => {
      if (failNext && args.collection === 'frogbot-chat-turns') {
        failNext = false;

        throw new Error('The database went away.');
      }

      return findByID(args);
    });

    model.respond({ text: 'Done.' });

    const route = `/agents/${agentSlug}?wait=false`;
    const failed = await post(route, { prompt: 'Hi' }, { signal: AbortSignal.timeout(5_000) });

    expect(failed.status).toBe(500);
    expect(model.requests).toHaveLength(0);

    const { docs } = await frogbot.find({ collection: chatsSlug, overrideAccess: true });
    const req = await frogbot.createRequest({});

    expect(await findTurnState({ req, chatId: docs[0].id })).toBe('idle');
    expect((await post(route, { prompt: 'Again', chatId: docs[0].id })).status).toBe(202);
    expect(await turnJobs()).toHaveLength(2);

    await vi.waitFor(async () => expect(await assistantTexts(docs[0].id)).toEqual(['Done.']), {
      timeout: 10_000,
    });
  });
});
