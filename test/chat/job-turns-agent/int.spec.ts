import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TURN_TASK_SLUG } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../../__helpers/shared/StubChatModel';
import { agentSlug, modelPort, usersSlug } from '../shared.js';
import { jobAgentSlug } from './config.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const password = 'frogbot-int-password';

describe('chat turns as jobs, opted into by one agent', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let headers: Record<string, string>;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-job-turns-agent');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    await booted.payload.db.deleteMany({ collection: 'payload-jobs', where: {} });

    await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'owner@frogbot.local', password },
      overrideAccess: true,
    });

    const login = await booted.restClient.post<{ token: string }>(`/api/${usersSlug}/login`, {
      email: 'owner@frogbot.local',
      password,
    });

    headers = { Authorization: `JWT ${login.body.token}` };
  });

  afterEach(() => {
    model.reset();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function send(agent: string) {
    const response = await fetch(`${booted.baseUrl}/api/agents/${agent}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ prompt: 'Hi' }),
    });

    return (await response.json()) as Record<string, unknown>;
  }

  async function turnJobs() {
    return (
      await booted.payload.db.find<{ log?: Array<{ output?: { outcome?: string } }> | null }>({
        collection: 'payload-jobs',
        where: { taskSlug: { equals: TURN_TASK_SLUG } },
        limit: 0,
      })
    ).docs;
  }

  it('runs only the opted-in agent as a job turn while the app switch is off', async () => {
    model.respond({ text: 'In the request.' }, { text: 'In a job.' });

    expect(await send(agentSlug)).toMatchObject({ status: 'completed', text: 'In the request.' });
    expect(await turnJobs()).toEqual([]);

    expect(await send(jobAgentSlug)).toMatchObject({ status: 'completed', text: 'In a job.' });

    await vi.waitFor(async () => {
      const jobs = await turnJobs();

      expect(jobs).toHaveLength(1);
      expect(jobs[0].log?.at(-1)?.output).toEqual({ outcome: 'finished' });
    });
  });
});
