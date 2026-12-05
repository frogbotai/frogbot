import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { AgentConfig, FrogBotRequest } from 'frogbot';
import { claimTurn, continueTurn, releaseTurn, runQueuedTurn } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import {
  agentSlug,
  chatsSlug,
  messagesSlug,
  modelPort,
  questionAgentSlug,
  usersSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const questionInput = {
  questions: [
    {
      header: 'Color',
      question: 'Which color should I use?',
      options: [{ label: 'Red' }, { label: 'Blue' }],
    },
  ],
};

type Chat = { id: number | string };

describe('agent modes: a chat stays with an agent the person may chat with', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let owner: Awaited<ReturnType<typeof signUp>>;
  let saved: Pick<AgentConfig, 'mode' | 'hidden' | 'access'>;

  const questioner = () => booted.frogbot.agents[questionAgentSlug].config;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'agent-modes');
    const { mode, hidden, access } = questioner();
    saved = { mode, hidden, access };
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    owner = await signUp('owner@agent-modes.test');
  });

  afterEach(() => {
    Object.assign(questioner(), saved);
    model.reset();
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function request(method: string, route: string, body?: unknown) {
    const response = await fetch(`${booted.baseUrl}/api${route}`, {
      method,
      headers: { 'content-type': 'application/json', ...owner?.headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    const text = await response.text();

    return {
      status: response.status,
      body: (text ? JSON.parse(text) : null) as Record<string, unknown>,
    };
  }

  async function signUp(email: string) {
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email, password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    const login = await fetch(`${booted.baseUrl}/api/${usersSlug}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: 'frogbot-int-password' }),
    });

    const { token } = (await login.json()) as { token: string };

    return { id: user.id, headers: { Authorization: `JWT ${token}` } };
  }

  async function createChat(agent: string): Promise<Chat> {
    return booted.frogbot.create({
      collection: chatsSlug,
      data: { user: owner.id, agent },
      overrideAccess: true,
    });
  }

  async function ownerRequest(): Promise<FrogBotRequest> {
    const user = await booted.frogbot.findByID({
      collection: usersSlug,
      id: owner.id,
      depth: 0,
      overrideAccess: true,
    });

    return booted.frogbot.createRequest({
      user: { ...user, collection: usersSlug },
    });
  }

  async function storedAgent(chat: Chat) {
    const stored = await booted.frogbot.findByID({
      collection: chatsSlug,
      id: chat.id,
      depth: 0,
      overrideAccess: true,
    });

    return (stored as { agent?: string }).agent;
  }

  async function storedMessages(chat: Chat) {
    const result = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chat.id } },
      sort: ['createdAt', 'id'],
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return result.docs as unknown as Array<{ role: string; author?: { via?: string } }>;
  }

  async function askQuestion(chat: Chat) {
    model.respond({ toolCalls: [{ id: 'call-question', name: 'question', input: questionInput }] });

    const result = await booted.frogbot.agents[questionAgentSlug].streamMessage({
      req: await ownerRequest(),
      chatId: chat.id,
      prompt: 'Paint the fence.',
      clientTools: { kinds: ['question'] },
    });

    if (!('persistence' in result)) throw new Error('Expected the turn to start.');

    await result.consumeStream();
    await result.persistence;
    model.reset();
  }

  it('POST /api/agents/:slug refuses a chat that belongs to another agent and runs nothing on its history', async () => {
    const chat = await createChat(questionAgentSlug);

    const response = await request('POST', `/agents/${agentSlug}`, {
      chatId: chat.id,
      prompt: 'Hello.',
    });

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'turn.not-found' });
    expect(await storedMessages(chat)).toEqual([]);
    expect(model.requests).toHaveLength(0);
  });

  it.each([
    ['a subagent', { mode: 'subagent' }, 403, 'agent.subagent-only'],
    ['a hidden agent', { hidden: true }, 400, 'request.invalid'],
    ['an agent the person may not use', { access: () => false }, 403, 'agent.access-denied'],
  ] as const)(
    'PATCH /api/chats/:id refuses moving a chat to %s',
    async (_, config, status, code) => {
      const chat = await createChat(agentSlug);

      Object.assign(questioner(), config);

      const response = await request('PATCH', `/${chatsSlug}/${chat.id}`, {
        agent: questionAgentSlug,
      });

      expect(response.status).toBe(status);
      expect(JSON.stringify(response.body)).toContain(code);
      expect(await storedAgent(chat)).toBe(agentSlug);
    },
  );

  it('PATCH /api/chats/:id names the agent field when it refuses a hidden agent', async () => {
    const chat = await createChat(agentSlug);

    questioner().hidden = true;

    const response = await request('PATCH', `/${chatsSlug}/${chat.id}`, {
      agent: questionAgentSlug,
    });

    expect(response.body).toMatchObject({
      errors: [{ data: { errors: [{ path: 'agent' }] } }],
    });
  });

  it('POST /api/chats refuses a chat on a subagent', async () => {
    questioner().mode = 'subagent';

    const response = await request('POST', `/${chatsSlug}`, { agent: questionAgentSlug });

    expect(response.status).toBe(403);
    expect(JSON.stringify(response.body)).toContain('agent.subagent-only');
  });

  it('POST /api/chats without an agent creates a chat on the default agent', async () => {
    const response = await request('POST', `/${chatsSlug}`, { title: 'No agent named' });

    expect(response.body).toMatchObject({ doc: { title: 'No agent named' } });
    expect(response.status).toBe(201);
  });

  it('PATCH /api/chats/:id moves a chat to an agent the person can chat with, and keeps a title edit on a subagent chat', async () => {
    const chat = await createChat(agentSlug);

    const moved = await request('PATCH', `/${chatsSlug}/${chat.id}`, { agent: questionAgentSlug });

    expect(moved.status).toBe(200);
    expect(await storedAgent(chat)).toBe(questionAgentSlug);

    questioner().mode = 'subagent';

    const renamed = await request('PATCH', `/${chatsSlug}/${chat.id}`, { title: 'Renamed' });

    expect(renamed.status).toBe(200);
  });

  it('continueTurn refuses a chat that now belongs to another agent than the one the caller checked', async () => {
    const chat = await createChat(questionAgentSlug);

    await expect(
      continueTurn({ req: await ownerRequest(), chatId: chat.id, agentSlug }),
    ).rejects.toMatchObject({ code: 'turn.not-found' });
  });

  it('compacting a chat on a subagent is refused', async () => {
    const chat = await createChat(questionAgentSlug);

    questioner().mode = 'subagent';

    const response = await request('POST', '/frogbot/chat/compact', { chatId: chat.id });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: 'agent.subagent-only' });
    expect(model.requests).toHaveLength(0);
  });

  it('a message code queues on a busy subagent chat runs once the chat is free', async () => {
    const chat = await createChat(questionAgentSlug);
    const req = await ownerRequest();

    questioner().mode = 'subagent';

    const claim = await claimTurn({ req, chatId: chat.id, from: 'idle' });

    const queued = await booted.frogbot.agents[questionAgentSlug].streamMessage({
      req,
      chatId: chat.id,
      prompt: 'Follow up.',
    });

    expect(queued).toMatchObject({ status: 'queued' });
    expect((await storedMessages(chat))[0]?.author?.via).toBe('code');

    model.respond({ text: 'Done.' });

    await releaseTurn({ req, claim: claim!, state: 'idle' });
    await runQueuedTurn({ frogbot: booted.frogbot, chatId: chat.id });

    await expect
      .poll(async () => (await storedMessages(chat)).map(({ role }) => role))
      .toEqual(['user', 'assistant']);
  });

  it('settle still dismisses a call on a chat whose agent became a subagent, and refuses an answer', async () => {
    const chat = await createChat(questionAgentSlug);

    await askQuestion(chat);

    questioner().mode = 'subagent';

    const settle = `/agents/${questionAgentSlug}/chats/${chat.id}/settle`;
    const answered = await request('POST', settle, {
      toolCallId: 'call-question',
      output: { answers: [{ header: 'Color', selected: ['Blue'] }] },
    });

    expect(answered.status).toBe(403);
    expect(answered.body).toMatchObject({ code: 'agent.subagent-only' });

    const dismissed = await request('POST', settle, {
      toolCallId: 'call-question',
      dismissed: true,
    });

    expect(dismissed.status).toBe(200);
    expect(dismissed.body).toMatchObject({ status: 'dismissed' });
    expect(model.requests).toHaveLength(0);
  });
});
