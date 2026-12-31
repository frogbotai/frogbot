import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { commitTransaction, type FrogBotRequest, initTransaction, killTransaction } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../../__helpers/shared/StubChatModel';
import { agentSlug, chatsSlug, modelPort, usersSlug } from '../shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Chat = { id: number | string; status?: string | null; lastOutcome?: string | null };

const within = <T>(promise: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(`${what} did not finish within ${ms} ms`)), ms);
    }),
  ]);

describe("a turn run inside its caller's transaction", () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let ownerId: number;
  let ownerUser: FrogBotRequest['user'];
  let open: FrogBotRequest | undefined;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-thread-transactions');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    const owner = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'owner@thread-transactions.test', password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    ownerId = owner.id;
    ownerUser = { ...owner, collection: usersSlug };
  });

  afterEach(async () => {
    model.reset();

    if (open) await killTransaction(open);

    open = undefined;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function serverChat(data: Record<string, unknown>): Promise<Chat> {
    return booted.frogbot.create({
      collection: chatsSlug,
      data: { agent: agentSlug, user: ownerId, ...data },
      overrideAccess: true,
    });
  }

  async function stored(id: Chat['id']): Promise<Chat> {
    return booted.frogbot.findByID({ collection: chatsSlug, id, depth: 0, overrideAccess: true });
  }

  async function ownerTransaction(): Promise<FrogBotRequest> {
    const req = await booted.frogbot.createRequest({ user: ownerUser });

    await initTransaction(req);
    open = req;

    return req;
  }

  async function commit(req: FrogBotRequest): Promise<void> {
    await within(commitTransaction(req), 10_000, 'commit');
    open = undefined;
  }

  it('saves lastOutcome once the transaction commits', async () => {
    const chat = await serverChat({ title: 'Existing' });
    const req = await ownerTransaction();

    model.respond({ text: 'In a transaction.' });

    await within(
      booted.frogbot.agents[agentSlug].generate({ chatId: chat.id, prompt: 'Hi', req }),
      20_000,
      'generate inside a transaction',
    );

    await commit(req);

    expect((await stored(chat.id))?.lastOutcome).toBe('completed');
  }, 40_000);

  it("saves a thread's done once the transaction commits", async () => {
    const parent = await serverChat({ title: 'Plan the release' });
    const child = await serverChat({ title: 'Build', parentChat: parent.id, kind: 'thread' });
    const req = await ownerTransaction();
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });

    model.respond({ text: 'Built.', hold });

    const run = booted.frogbot.agents[agentSlug].generate({ chatId: child.id, prompt: 'Go', req });

    await vi
      .waitFor(() => expect(model.requests).toHaveLength(1), { timeout: 30_000 })
      .finally(release);

    await within(run, 30_000, 'generate inside a transaction');
    await commit(req);

    const after = await stored(child.id);

    expect([after?.status, after?.lastOutcome]).toEqual(['done', 'completed']);
  }, 90_000);

  it('saves nothing when the transaction rolls back', async () => {
    const parent = await serverChat({ title: 'Plan the release' });
    const child = await serverChat({ title: 'Build', parentChat: parent.id, kind: 'thread' });
    const req = await ownerTransaction();

    model.respond({ text: 'Built.' });

    await within(
      booted.frogbot.agents[agentSlug].generate({ chatId: child.id, prompt: 'Go', req }),
      20_000,
      'generate inside a transaction',
    );

    await killTransaction(req);
    open = undefined;

    const after = await stored(child.id);

    expect([after?.status ?? null, after?.lastOutcome ?? null]).toEqual([null, null]);
  }, 40_000);
});
