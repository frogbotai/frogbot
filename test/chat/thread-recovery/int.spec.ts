import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { AgentInstance, StartThreadResult, Tool } from 'frogbot';
import {
  claimTurn,
  compactChat,
  releaseTurn,
  resumeExpiredTurns,
  runQueuedTurn,
} from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { chargeThreadWake } from '../../../packages/frogbot/src/chat/turn/threadWakes.js';
import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import type { StubChatModel, StubChatRequest } from '../../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../../__helpers/shared/StubChatModel';
import { chatsSlug, messagesSlug, modelPort, turnsSlug, usersSlug } from '../shared.js';

const wait = { timeout: 10_000 };
const never = new Promise<never>(() => {});

const coordinator = (request: StubChatRequest) =>
  request.tools?.some(({ function: tool }) => tool.name === 'start_thread') === true;

const isNotice = (data: unknown) =>
  (data as { clientNonce?: string } | undefined)?.clientNonce?.startsWith('thread-notice:') ===
  true;

describe("thread results after the parent's server went away", () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let owner: { id: number };
  let parent: number;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(path.dirname(fileURLToPath(import.meta.url)), 'thread-recovery');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    owner = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'owner@thread-recovery.test', password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    const chat = await booted.frogbot.create({
      collection: chatsSlug,
      data: { user: owner.id, agent: 'coordinator', title: 'Release' },
      overrideAccess: true,
    });

    parent = chat.id;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    model.reset();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  const ownerRequest = () =>
    booted.frogbot.createRequest({ user: { ...owner, collection: usersSlug } as never });

  async function start(title = 'Check'): Promise<number> {
    const tool = booted.frogbot.agents.coordinator.config.tools?.find(
      ({ slug }) => slug === 'start_thread',
    ) as Tool;

    const result = (await tool.execute(
      tool.inputSchema.parse({ agent: 'worker', title, prompt: `Check ${title}.` }),
      {
        req: await ownerRequest(),
        agent: { slug: 'coordinator', runId: 'run', chatId: parent, toolCallId: `start-${title}` },
        overrideAccess: false,
      },
    )) as StartThreadResult;

    if (!('threadId' in result)) throw new Error(result.error);

    return result.threadId as number;
  }

  async function messages(chat: number = parent) {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chat } },
      sort: ['createdAt', 'id'],
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return docs;
  }

  const notices = async () => (await messages()).filter(isNotice);

  const replies = async () => (await messages()).filter(({ role }) => role === 'assistant');

  async function turn(chat: number = parent) {
    return booted.frogbot.findByID({
      collection: turnsSlug,
      id: String(chat),
      depth: 0,
      disableErrors: true,
      overrideAccess: true,
    });
  }

  async function expireLease(chat: number = parent): Promise<void> {
    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(chat) } },
      data: { leaseUntil: new Date(Date.now() - 1_000).toISOString() },
    });
  }

  async function sweep(times = 1): Promise<void> {
    for (let i = 0; i < times; i += 1) {
      await resumeExpiredTurns(await booted.frogbot.createRequest({}));
    }
  }

  const doneThread = (id: number) =>
    vi.waitFor(async () => {
      const chat = await booted.frogbot.findByID({
        collection: chatsSlug,
        id,
        depth: 0,
        overrideAccess: true,
      });

      expect(chat.status).toBe('done');
    }, wait);

  const wakes = () => model.requests.filter(coordinator);

  const settle = () =>
    // eslint-disable-next-line no-restricted-syntax -- proves no turn starts: a sweep that wakes nobody leaves no event to wait on
    new Promise((resolve) => setTimeout(resolve, 300));

  async function expectOneDelivery(
    { threadWakes }: { threadWakes: number },
    ...results: string[]
  ): Promise<void> {
    await vi.waitFor(async () => {
      expect(await replies()).toHaveLength(1);
      expect((await turn())?.state).toBe('idle');
    }, wait);

    await sweep(2);
    await settle();

    expect(wakes()).toHaveLength(1);
    expect((await turn())?.threadWakes).toBe(threadWakes);
    expect((await notices()).map(({ status }) => status)).toEqual(results.map(() => 'active'));

    for (const result of results) {
      expect(JSON.stringify(wakes()[0].messages).split(result)).toHaveLength(2);
    }
  }

  function crashOnNotice(at: 'before' | 'after') {
    const create = booted.frogbot.create.bind(booted.frogbot);
    const spy = vi
      .spyOn(booted.frogbot, 'create')
      .mockImplementation(async (args: Parameters<typeof create>[0]) => {
        if (!isNotice(args.data)) return create(args);
        if (at === 'after') await create(args);

        spy.mockRestore();

        return never;
      });

    return spy;
  }

  it.each(['before', 'after'] as const)(
    'delivers a result once when the server died right %s its message was saved',
    async (at) => {
      model.respond({ text: 'RESULT-A' }, { when: coordinator, text: 'Received.' });
      const spy = crashOnNotice(at);
      const thread = await start();

      await doneThread(thread);
      await vi.waitFor(() => expect(vi.isMockFunction(booted.frogbot.create)).toBe(false), wait);

      expect(spy).toBeDefined();
      expect(await notices()).toHaveLength(at === 'before' ? 0 : 1);
      expect(wakes()).toHaveLength(0);

      await sweep();
      await expectOneDelivery({ threadWakes: 1 }, 'RESULT-A');
    },
  );

  it("reports the thread's own reply when it has answered again since", async () => {
    model.respond({ text: 'RESULT-A' }, { when: coordinator, text: 'Received.' });
    crashOnNotice('before');
    const thread = await start();

    await doneThread(thread);
    await vi.waitFor(() => expect(vi.isMockFunction(booted.frogbot.create)).toBe(false), wait);

    await booted.frogbot.create({
      collection: messagesSlug,
      data: {
        id: 'later-reply',
        chat: thread,
        role: 'assistant',
        parts: [{ type: 'text', text: 'RESULT-LATER' }],
      },
      overrideAccess: true,
    });

    await sweep();
    await expectOneDelivery({ threadWakes: 1 }, 'RESULT-A');

    expect(JSON.stringify(wakes()[0].messages)).not.toContain('RESULT-LATER');
  });

  it('wakes nobody for an owner who may no longer use the agent', async () => {
    model.respond({ text: 'RESULT-A' });
    crashOnNotice('before');
    await doneThread(await start());
    await vi.waitFor(() => expect(vi.isMockFunction(booted.frogbot.create)).toBe(false), wait);

    await booted.frogbot.update({
      collection: usersSlug,
      id: owner.id,
      data: { name: 'Suspended' },
      overrideAccess: true,
    });

    await sweep(2);
    await settle();

    expect(wakes()).toHaveLength(0);
    expect((await turn())?.threadWakes ?? 0).toBe(0);
    expect((await turn())?.state).toBe('idle');
  });

  async function dieBeforeParentJob(): Promise<void> {
    const queue = booted.frogbot.jobs.queue.bind(booted.frogbot.jobs);

    const spy = vi
      .spyOn(booted.frogbot.jobs, 'queue')
      .mockImplementation((args: Parameters<typeof queue>[0]) => {
        if ((args as { input?: { agent?: string } }).input?.agent !== 'coordinator') {
          return queue(args);
        }

        spy.mockRestore();

        return never;
      });

    await start();
    await vi.waitFor(async () => expect((await notices())[0]?.status).toBe('active'), wait);
    await vi.waitFor(() => expect(vi.isMockFunction(booted.frogbot.jobs.queue)).toBe(false), wait);
  }

  async function setWakes(threadWakes: number): Promise<void> {
    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(parent) } },
      data: { threadWakes },
    });
  }

  it.each([
    ['its first wake-up', 0],
    ['its last wake-up', 2],
  ])(
    'counts %s once when the server died after counting it and before reading a result',
    async (_, used) => {
      const req = await ownerRequest();
      const claim = await claimTurn({ req, chatId: parent, from: 'idle' });

      model.respond(
        { text: 'RESULT-A' },
        { text: 'RESULT-B' },
        { when: coordinator, text: 'Received both.' },
      );

      await setWakes(used);
      await start('api');
      await start('web');
      await vi.waitFor(async () => expect(await notices()).toHaveLength(2), wait);

      expect(await chargeThreadWake({ req: req as never, claim: claim!, maxWakes: 3 })).toBe(true);
      expect(await turn()).toMatchObject({
        state: 'running',
        job: null,
        wakeTurn: claim!.attempt,
        threadWakes: used + 1,
      });
      expect((await notices()).map(({ status }) => status)).toEqual(['queued', 'queued']);

      await sweep();

      expect(wakes()).toHaveLength(0);

      await expireLease();
      await Promise.all([sweep(), sweep()]);
      await expectOneDelivery({ threadWakes: used + 1 }, 'RESULT-A', 'RESULT-B');
    },
  );

  it('gives the last wake-up back when the result changed before the chat could read it', async () => {
    const findByID = booted.frogbot.findByID.bind(booted.frogbot);
    const claim = await claimTurn({ req: await ownerRequest(), chatId: parent, from: 'idle' });
    let changed = false;

    await releaseTurn({ req: await ownerRequest(), claim: claim!, state: 'idle' });
    await setWakes(2);

    vi.spyOn(booted.frogbot, 'findByID').mockImplementation(
      async (args: Parameters<typeof findByID>[0]) => {
        const doc = await findByID(args);

        if (!changed && args.collection === turnsSlug && args.id === String(parent)) {
          const [notice] = doc && 'state' in doc && doc.state === 'running' ? await notices() : [];

          if (notice) {
            changed = true;

            await booted.payload.db.updateOne({
              collection: messagesSlug,
              id: notice.id,
              data: { version: (notice.version ?? 0) + 1 },
            });
          }
        }

        return doc;
      },
    );

    model.respond({ text: 'RESULT-A' }, { when: coordinator, text: 'Received.' });
    await start();
    await expectOneDelivery({ threadWakes: 3 }, 'RESULT-A');

    expect(changed).toBe(true);
  });

  it('runs a wake-up whose job never started, and counts it once', async () => {
    model.respond({ text: 'RESULT-A' }, { when: coordinator, text: 'Received.' });
    await dieBeforeParentJob();

    expect(await turn()).toMatchObject({ state: 'running', job: null, threadWakes: 1 });

    await sweep();

    expect(wakes()).toHaveLength(0);

    await expireLease();
    await Promise.all([sweep(), sweep()]);
    await expectOneDelivery({ threadWakes: 1 }, 'RESULT-A');
  });

  it('keeps the results of a stopped wake-up whose job never started held', async () => {
    model.respond({ text: 'RESULT-A' }, { when: coordinator, text: 'Received.' });
    await dieBeforeParentJob();

    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(parent) } },
      data: { stopRequestedAt: new Date().toISOString(), threadsHeld: true },
    });

    await expireLease();
    await sweep(3);
    await settle();

    expect(wakes()).toHaveLength(0);
    expect((await turn())?.state).toBe('idle');
    expect((await notices()).map(({ status }) => status)).toEqual(['queued']);
  });

  it('leaves results queued once the chat used its wake-ups', async () => {
    model.respond({ text: 'RESULT-A' });
    crashOnNotice('after');
    await doneThread(await start());
    await vi.waitFor(async () => expect(await notices()).toHaveLength(1), wait);

    const claim = await claimTurn({ req: await ownerRequest(), chatId: parent, from: 'idle' });

    await releaseTurn({ req: await ownerRequest(), claim: claim!, state: 'idle' });

    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(parent) } },
      data: { threadWakes: 3 },
    });

    const before = (await turn())?.attempt;

    await sweep(2);
    await runQueuedTurn({ frogbot: booted.frogbot, chatId: parent });
    await settle();

    expect(wakes()).toHaveLength(0);
    expect((await turn())?.attempt).toBe(before);
    expect((await notices()).map(({ status }) => status)).toEqual(['queued']);
  });

  async function exchange(chat: number, agent: string, count: number): Promise<void> {
    const agents: Record<string, AgentInstance> = booted.frogbot.agents;

    for (let i = 0; i < count; i += 1) {
      const running = await agents[agent].streamMessage({
        req: await ownerRequest(),
        chatId: chat,
        prompt: `Question ${i}.`,
      });

      if (!('persistence' in running)) throw new Error('Expected the turn to start.');

      await running.consumeStream();
      await running.persistence;
    }
  }

  it('delivers both results that waited for a manual compaction whose server died, and drops its late summary', async () => {
    model.respond({ text: 'One.' }, { text: 'Two.' });
    await exchange(parent, 'coordinator', 2);

    const summary = Promise.withResolvers<void>();

    model.respondSummary({ text: '## Objective\n- Release.', hold: summary.promise });

    const compacting = compactChat({ req: await ownerRequest(), chatId: parent }).then(
      () => 'compacted',
      (error: { code?: string }) => error.code,
    );

    await vi.waitFor(() => expect(model.summaryRequests).toHaveLength(1), wait);

    model.respond(
      { when: (request) => !coordinator(request), text: 'RESULT-A' },
      { when: (request) => !coordinator(request), text: 'RESULT-B' },
      { when: coordinator, text: 'Received both.' },
    );

    await start('api');
    await start('web');
    await vi.waitFor(async () => expect(await notices()).toHaveLength(2), wait);

    await expireLease();
    await sweep();
    await vi.waitFor(async () => expect(await replies()).toHaveLength(3), wait);

    summary.resolve();

    expect(await compacting).toBe('turn.in-progress');
    expect(await replies()).toHaveLength(3);
    expect(wakes()).toHaveLength(3);
    expect((await turn())?.threadWakes).toBe(1);

    for (const result of ['RESULT-A', 'RESULT-B']) {
      expect(JSON.stringify(wakes()[2].messages).split(result)).toHaveLength(2);
    }
  });

  it('does not call a finished thread failed when only its compaction was cut off', async () => {
    model.respond({ text: 'RESULT-A' }, { when: coordinator, text: 'Received.' });
    const thread = await start();

    await expectOneDelivery({ threadWakes: 1 }, 'RESULT-A');
    model.respond({ text: 'RESULT-B' }, { when: coordinator, text: 'Received again.' });
    await exchange(thread, 'worker', 1);
    await vi.waitFor(async () => expect(await replies()).toHaveLength(2), wait);

    const summary = Promise.withResolvers<void>();

    model.respondSummary({ text: 'Too late.', hold: summary.promise });

    const compacting = compactChat({ req: await ownerRequest(), chatId: thread }).catch(() => {});

    await vi.waitFor(() => expect(model.summaryRequests).toHaveLength(1), wait);

    await expireLease(thread);
    await sweep(2);
    await settle();

    expect((await turn(thread))?.state).toBe('idle');

    await doneThread(thread);

    expect(await notices()).toHaveLength(2);

    summary.resolve();
    await compacting;
  });
});
