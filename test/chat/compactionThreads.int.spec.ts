import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { type BootedFrogBot, bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import {
  startStubChatModel,
  type StubChatModel,
  type StubChatRequest,
} from '../__helpers/shared/StubChatModel';
import {
  approverAgentSlug,
  chatsSlug,
  messagesSlug,
  modelPort,
  threaderAgentSlug,
  turnsSlug,
  usersSlug,
} from './shared.js';

const repos = ['api', 'web'];
const summary = '## Objective\n- Resume the coordinated release.';
const wait = { timeout: 10_000 };
const coordinator = (request: StubChatRequest) =>
  request.tools?.some(({ function: tool }) => tool.name === 'start_thread') === true;

function gate() {
  let release!: () => void;

  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { hold, release };
}

describe('worker results during parent compaction', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);

    booted = await bootFrogBot(
      fileURLToPath(new URL('.', import.meta.url)),
      'chat-compaction-threads',
    );

    await clearAndSeed(booted.frogbot, 'empty');
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  it('delivers both follow-ups in one wake after the checkpoint, then keeps them when the owner returns', async ({
    onTestFinished,
  }) => {
    const person = { email: 'coordinator@example.test', password: 'frogbot-int-password' };
    const owner = await booted.frogbot.create({
      collection: usersSlug,
      data: person,
      overrideAccess: true,
    });

    const login = await booted.restClient.post<{ token: string }>(
      `/api/${usersSlug}/login`,
      person,
    );

    const headers = { Authorization: `JWT ${login.body.token}` };
    const parent = await booted.frogbot.create({
      collection: chatsSlug,
      data: { user: owner.id, agent: threaderAgentSlug, title: 'Coordinate the release' },
      overrideAccess: true,
    });

    const chatId = parent.id;
    const send = (prompt: string) =>
      booted.restClient.post(`/api/agents/${threaderAgentSlug}`, { chatId, prompt }, { headers });

    const requests = () => model.requests.filter(coordinator);
    const turn = () =>
      booted.frogbot.findByID({
        collection: turnsSlug,
        id: String(chatId),
        depth: 0,
        overrideAccess: true,
      });

    const notices = async () => {
      const { docs } = await booted.frogbot.find({
        collection: messagesSlug,
        where: { chat: { equals: chatId } },
        pagination: false,
        depth: 0,
        overrideAccess: true,
      });

      return docs.filter(({ clientNonce }) => clientNonce?.startsWith('thread-notice:'));
    };

    const initial = gate();
    const workers = gate();
    const compact = gate();

    onTestFinished(() => {
      initial.release();
      workers.release();
      compact.release();
    });

    model.respond(
      {
        when: coordinator,
        toolCalls: repos.map((repo) => ({
          id: `start-${repo}`,
          name: 'start_thread',
          input: { agent: approverAgentSlug, title: repo, prompt: `Check ${repo}.` },
        })),
      },
      { when: coordinator, text: 'Started both checks.', hold: initial.hold },
      { when: coordinator, text: 'Both initial checks completed.' },
      { text: 'Initial pass.' },
      { text: 'Initial pass.' },
    );

    const started = send('Check the original release.');

    await vi.waitFor(async () => expect(await notices()).toHaveLength(2), wait);
    initial.release();

    expect((await started).status).toBe(200);

    await vi.waitFor(() => expect(requests()).toHaveLength(3), wait);
    await vi.waitFor(async () => expect((await turn()).state).toBe('idle'), wait);

    const { docs: threads } = await booted.frogbot.find({
      collection: chatsSlug,
      where: { parentChat: { equals: chatId } },
      sort: 'title',
      depth: 0,
      overrideAccess: true,
    });

    expect(threads.map(({ title }) => title)).toEqual(repos);
    expect(threads.map(({ status }) => status)).toEqual(['done', 'done']);

    model.respond(
      {
        when: coordinator,
        toolCalls: threads.map(({ id, title }) => ({
          id: `again-${title}`,
          name: 'message_thread',
          input: { threadId: id, message: `Recheck ${title}.` },
        })),
      },
      { when: coordinator, text: 'Both follow-ups are running.' },
      ...repos.map((repo) => ({
        when: (request: StubChatRequest) =>
          !coordinator(request) &&
          JSON.stringify(request.messages.at(-1)).includes(`Recheck ${repo}.`),
        text: `verified-${repo}-followup`,
        hold: workers.hold,
      })),
      { when: coordinator, text: 'Both follow-ups are in.' },
      { when: coordinator, text: 'We can release.' },
    );

    expect((await send('Recheck both workspaces.')).status).toBe(200);

    await vi.waitFor(
      () => expect(model.requests.filter((request) => !coordinator(request))).toHaveLength(4),
      wait,
    );

    expect(requests()).toHaveLength(5);
    expect(await notices()).toHaveLength(2);

    model.respondSummary({ text: summary, hold: compact.hold });
    const pending = booted.restClient.post('/api/frogbot/chat/compact', { chatId }, { headers });

    await vi.waitFor(() => expect(model.summaryRequests).toHaveLength(1), wait);
    workers.release();

    await vi.waitFor(async () => expect(await notices()).toHaveLength(4), wait);

    const queued = (await notices()).filter(({ status }) => status === 'queued');

    expect(queued).toHaveLength(2);
    expect(await turn()).toMatchObject({ state: 'running', threadWakes: 0 });
    expect(requests()).toHaveLength(5);
    expect(JSON.stringify(model.summaryRequests)).not.toContain('verified-');

    compact.release();

    expect((await pending).status).toBe(200);

    await vi.waitFor(() => expect(requests()).toHaveLength(6), wait);
    await vi.waitFor(async () => expect((await turn()).state).toBe('idle'), wait);

    expect((await turn()).threadWakes).toBe(1);
    expect((await notices()).map(({ status }) => status)).toEqual([
      'active',
      'active',
      'active',
      'active',
    ]);
    expect((await send('Can we release now?')).status).toBe(200);
    expect(requests()).toHaveLength(7);
    expect((await turn()).threadWakes).toBe(0);
    expect(await notices()).toHaveLength(4);

    for (const request of requests().slice(5)) {
      const prompt = JSON.stringify(request.messages);
      const user = request.messages.filter(({ role }) => role === 'user');

      expect(prompt.split('<conversation-checkpoint>')).toHaveLength(2);
      expect(prompt).toContain('Resume the coordinated release.');
      expect(prompt).not.toContain('Check the original release.');

      for (const { id, title } of threads) {
        const marker = `verified-${title}-followup`;

        expect(prompt.split(marker)).toHaveLength(2);
        expect(
          user.find(({ content }) => JSON.stringify(content).includes(marker))?.content,
        ).toContain(`(threadId ${id}) is done.`);
      }
    }

    expect(JSON.stringify(requests()[6].messages)).toContain('Both follow-ups are in.');
    expect(JSON.stringify(requests()[6].messages.at(-1))).toContain('Can we release now?');
  });
});
