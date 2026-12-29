import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resumeExpiredTurns, TURN_TASK_SLUG } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../../__helpers/shared/StubChatModel';
import { agentSlug, chatsSlug, modelPort, usersSlug } from '../shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const turnsSlug = 'frogbot-chat-turns';

describe('a thread trashed while its job turn has lost its server', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-job-turns-resume');
    await clearAndSeed(booted.frogbot, 'empty');
    await booted.payload.db.deleteMany({ collection: 'payload-jobs', where: {} });
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  it('stays stopped: the resume sweep leaves it in Trash', async () => {
    const email = 'member@frogbot.local';
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email, password: 'frogbot-int-password', name: 'Member' },
      overrideAccess: true,
    });

    const login = await booted.restClient.post<{ token: string }>(`/api/${usersSlug}/login`, {
      email,
      password: 'frogbot-int-password',
    });

    const headers = { Authorization: `JWT ${login.body.token}` };

    const parent = await booted.frogbot.create({
      collection: chatsSlug,
      data: { agent: agentSlug, user: user.id, title: 'Plan' },
      overrideAccess: true,
    });

    let open!: () => void;
    const hold = new Promise<void>((resolve) => {
      open = resolve;
    });

    model.respond({ text: 'Never sent.', hold }, { text: 'Resumed in Trash.' });

    const response = await fetch(`${booted.baseUrl}/api/agents/${agentSlug}?wait=false`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ prompt: 'Hi' }),
    });

    const { chatId } = (await response.json()) as { chatId: string };
    const child = { id: chatId };

    await booted.frogbot.update({
      collection: chatsSlug,
      id: chatId,
      data: { parentChat: parent.id, kind: 'thread' },
      overrideAccess: true,
    });

    await vi.waitFor(
      async () => {
        const row = (await booted.frogbot.findByID({
          collection: turnsSlug,
          id: String(child.id),
          depth: 0,
          disableErrors: true,
          overrideAccess: true,
        })) as { job?: string | null } | null;

        expect(row?.job).toBeTruthy();
      },
      { timeout: 5_000 },
    );

    await booted.payload.db.updateOne({
      collection: turnsSlug,
      where: { id: { equals: String(child.id) } },
      data: { leaseUntil: new Date(Date.now() - 1_000).toISOString() },
    });

    await booted.frogbot.update({
      collection: chatsSlug,
      id: parent.id,
      data: { deletedAt: new Date().toISOString() },
      trash: true,
      overrideAccess: true,
    });

    const resumed = await resumeExpiredTurns(await booted.frogbot.createRequest({}));

    open();

    expect(resumed).toBe(0);

    await vi.waitFor(
      async () => {
        const { docs } = await booted.payload.db.find<{ completedAt?: string | null }>({
          collection: 'payload-jobs',
          where: { taskSlug: { equals: TURN_TASK_SLUG } },
          limit: 0,
        });

        expect(docs).toHaveLength(1);
        expect(docs[0]?.completedAt).toBeTruthy();
      },
      { timeout: 10_000 },
    );
  });
});
