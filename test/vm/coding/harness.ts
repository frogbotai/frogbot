import type { FrogBotInstance } from 'frogbot';
import type { BashResult } from 'frogbot/tools';
import { bash } from 'frogbot/tools';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { policy, ran, usersSlug } from './shared.js';

export type User = NonNullable<Parameters<FrogBotInstance['vm']['get']>[0]['user']>;

export type Ctx = Parameters<ReturnType<typeof bash>['execute']>[1];

export type CtxArgs = {
  chatId?: string | null;
  user?: User;
  overrideAccess?: boolean;
  runId?: string;
  toolCallId?: string;
};

/** Boots FrogBot with the fake VM for one spec file, and resets it before each test. */
export function codingHarness(dirname: string) {
  let booted: BootedFrogBot;
  let calls = 0;

  const state = {} as { frogbot: FrogBotInstance; owner: User; chatId: string };

  async function createUser(email: string): Promise<User> {
    const user = await state.frogbot.create({
      collection: usersSlug,
      data: { email, password: 'frogbot-test-password' },
      overrideAccess: true,
    });

    return { ...user, collection: usersSlug };
  }

  async function ctxOf({
    chatId = state.chatId,
    user = state.owner,
    overrideAccess = false,
    runId = 'run-1',
    toolCallId,
  }: CtxArgs = {}): Promise<Ctx> {
    const req = await state.frogbot.createRequest({});

    req.user = user;
    calls += 1;

    return {
      req,
      agent: {
        slug: 'coder',
        runId,
        toolCallId: toolCallId ?? `call-${calls}`,
        ...(chatId === null ? {} : { chatId }),
      },
      overrideAccess,
    };
  }

  async function chatVMs(chatId = state.chatId) {
    const { docs } = await state.frogbot.vm.find({
      contextRef: { collection: 'chats', id: chatId },
    });

    return docs;
  }

  async function run(command: string, extra: Record<string, unknown> = {}, ctx?: Ctx) {
    return (await bash().execute({ command, ...extra }, ctx ?? (await ctxOf()))) as BashResult;
  }

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
    state.frogbot = booted.frogbot;
  });

  afterAll(async () => {
    await booted?.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(state.frogbot, 'empty');
    state.owner = await createUser('coder@example.com');
    const chat = await state.frogbot.create({
      collection: 'chats',
      data: { user: state.owner.id },
      overrideAccess: true,
    });

    state.chatId = String(chat.id);
    ran.length = 0;
  });

  afterEach(() => {
    delete policy.read;
    delete policy.write;
    vi.restoreAllMocks();
  });

  return { state, createUser, ctxOf, chatVMs, run };
}
