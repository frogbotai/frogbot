import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { toPayloadRequest } from 'frogbot/internal';
import { claimTurn, findTurnState, releaseTurn } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import {
  agentSlug,
  approvedCalls,
  approverAgentSlug,
  chatsSlug,
  modelPort,
  turnsSlug,
  usersSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Chat = {
  id: number | string;
  kind?: string | null;
  status?: string | null;
  lastOutcome?: string | null;
  deletedAt?: string | null;
};

type AgentJSON = { status: string; chatId: number | string; code?: string };

const close = { id: 'call-close', name: 'close_ticket', input: { ticket: 'T-1' } };

describe('thread chats: a saved status, and a life of their own', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let ownerId: number;
  let headers: Record<string, string>;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-threads');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    const owner = await booted.frogbot.create({
      collection: usersSlug,
      data: { email: 'owner@threads.test', password: 'frogbot-int-password' },
      overrideAccess: true,
    });

    ownerId = owner.id;

    const login = await fetch(`${booted.baseUrl}/api/${usersSlug}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@threads.test', password: 'frogbot-int-password' }),
    });

    const { token } = (await login.json()) as { token: string };

    headers = { 'content-type': 'application/json', Authorization: `JWT ${token}` };
  });

  afterEach(() => {
    model.reset();
    approvedCalls.length = 0;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function serverChat(data: Record<string, unknown>): Promise<Chat> {
    return booted.frogbot.create({
      collection: chatsSlug,
      data: { agent: approverAgentSlug, user: ownerId, ...data },
      overrideAccess: true,
    });
  }

  async function thread(parent: Chat, title = 'Close the ticket'): Promise<Chat> {
    return serverChat({ title, parentChat: parent.id, kind: 'thread' });
  }

  async function stored(id: Chat['id']): Promise<Chat> {
    return booted.frogbot.findByID({
      collection: chatsSlug,
      id,
      depth: 0,
      overrideAccess: true,
    });
  }

  async function send(slug: string, body: Record<string, unknown>) {
    const response = await fetch(`${booted.baseUrl}/api/agents/${slug}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    return { status: response.status, body: (await response.json()) as AgentJSON };
  }

  async function settle(chatId: Chat['id'], body: Record<string, unknown>) {
    const response = await fetch(
      `${booted.baseUrl}/api/agents/${approverAgentSlug}/chats/${chatId}/settle`,
      { method: 'POST', headers, body: JSON.stringify(body) },
    );

    return { status: response.status, body: (await response.json()) as AgentJSON };
  }

  it('reads working while its turn runs, blocked while it waits on a person, then done', async () => {
    const parent = await serverChat({ title: 'Plan the release' });
    const child = await thread(parent);
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });

    model.respond({ toolCalls: [close], hold });

    const paused = send(approverAgentSlug, { chatId: child.id, prompt: 'Close T-1.' });

    await vi.waitFor(async () => expect((await stored(child.id)).status).toBe('working'));

    release();

    expect((await paused).body.status).toBe('awaiting-input');
    expect(await stored(child.id)).toMatchObject({ status: 'blocked' });
    expect((await stored(child.id)).lastOutcome ?? null).toBeNull();

    model.respond({ text: 'Closed it.' });

    const settled = await settle(child.id, { toolCallId: 'call-close', approved: true });

    expect(settled.status).toBe(200);
    expect(approvedCalls).toEqual([{ tool: 'close_ticket', input: { ticket: 'T-1' } }]);
    expect(await stored(child.id)).toMatchObject({ status: 'done', lastOutcome: 'completed' });

    const plan = await stored(parent.id);

    expect([plan.status ?? null, plan.lastOutcome ?? null]).toEqual([null, null]);
  });

  it('reads stopped when the person stops its turn', async () => {
    const child = await thread(await serverChat({ title: 'Plan the release' }));
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });

    model.respond({ text: 'Working on it.', hold });

    const running = send(approverAgentSlug, { chatId: child.id, prompt: 'Close T-1.' });

    await vi.waitFor(async () => expect((await stored(child.id)).status).toBe('working'));

    const turn = await booted.frogbot.findByID({
      collection: turnsSlug,
      id: String(child.id),
      depth: 0,
      overrideAccess: true,
    });

    const stopped = await fetch(
      `${booted.baseUrl}/api/agents/${approverAgentSlug}/chats/${child.id}/stop`,
      { method: 'POST', headers, body: JSON.stringify({ turnId: turn.attempt }) },
    );

    expect(stopped.status).toBe(202);

    release();
    await running;

    await vi.waitFor(async () =>
      expect(await stored(child.id)).toMatchObject({ status: 'stopped', lastOutcome: 'stopped' }),
    );
  });

  it('reads failed when its turn fails', async () => {
    const child = await thread(await serverChat({ title: 'Plan the release' }));

    model.respond({ error: { status: 400, body: { error: { message: 'Bad request.' } } } });

    expect((await send(approverAgentSlug, { chatId: child.id, prompt: 'Close T-1.' })).status).toBe(
      502,
    );

    await vi.waitFor(async () =>
      expect(await stored(child.id)).toMatchObject({ status: 'failed', lastOutcome: 'failed' }),
    );
  });

  it('reads failed once the server running its turn went away', async () => {
    const child = await thread(await serverChat({ title: 'Plan the release' }));

    await booted.frogbot.create({
      collection: turnsSlug,
      data: {
        id: String(child.id),
        state: 'running',
        attempt: 'crashed',
        leaseUntil: new Date(Date.now() - 1_000).toISOString(),
      },
      overrideAccess: true,
    });

    await expect(
      findTurnState({ req: await booted.frogbot.createRequest({}), chatId: child.id }),
    ).resolves.toBe('idle');
    expect(await stored(child.id)).toMatchObject({ status: 'failed', lastOutcome: 'failed' });
  });

  it("saves how a person's chat ended, with no thread status", async () => {
    model.respond({ text: 'Hello.' });

    const { body } = await send(agentSlug, { prompt: 'Hi.' });

    await vi.waitFor(async () => {
      const chat = await stored(body.chatId);

      expect([chat.lastOutcome, chat.status ?? null]).toEqual(['completed', null]);
    });
  });

  it("leaves threads out of the person's chat list, and lists them by parent and status over REST", async () => {
    const parent = await serverChat({ title: 'Plan the release' });
    const done = await serverChat({
      title: 'Write notes',
      parentChat: parent.id,
      kind: 'thread',
      status: 'done',
    });

    await serverChat({
      title: 'Run tests',
      parentChat: parent.id,
      kind: 'thread',
      status: 'working',
    });

    const owner = await booted.frogbot.findByID({
      collection: usersSlug,
      id: ownerId,
      depth: 0,
      overrideAccess: true,
    });

    const req = await booted.frogbot.createRequest({ user: { ...owner, collection: usersSlug } });

    const baseFilter = await booted.payload.collections[chatsSlug].config.admin.baseFilter?.({
      limit: 10,
      page: 1,
      req: toPayloadRequest(req),
      sort: '',
    });

    const listed = await booted.frogbot.find({
      collection: chatsSlug,
      depth: 0,
      limit: 10,
      ...(baseFilter ? { where: baseFilter } : {}),
      req,
      overrideAccess: false,
    });

    expect(listed.docs.map(({ id }) => id)).toEqual([parent.id]);

    const query = new URLSearchParams({
      'where[parentChat][equals]': String(parent.id),
      'where[status][equals]': 'done',
      depth: '0',
    });

    const response = await fetch(`${booted.baseUrl}/api/${chatsSlug}?${query}`, { headers });
    const page = (await response.json()) as { docs: Chat[] };

    expect(response.status).toBe(200);
    expect(page.docs.map(({ id, kind, status }) => ({ id, kind, status }))).toEqual([
      { id: done.id, kind: 'thread', status: 'done' },
    ]);

    const chatList = new URLSearchParams({
      depth: '0',
      'where[and][0][kind][not_equals]': 'consult',
      'where[and][1][kind][not_equals]': 'thread',
    });

    const sidebar = (await (
      await fetch(`${booted.baseUrl}/api/${chatsSlug}?${chatList}`, { headers })
    ).json()) as { docs: Chat[] };

    expect(sidebar.docs.map(({ id }) => id)).toEqual([parent.id]);
  });

  it('reads working when a turn is claimed while the one before it saves its end', async () => {
    const child = await thread(await serverChat({ title: 'Plan the release' }));
    const req = await booted.frogbot.createRequest({});
    const first = await claimTurn({ req, chatId: child.id, from: 'idle' });

    expect((await stored(child.id)).status).toBe('working');

    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });

    let reached!: () => void;
    const atGate = new Promise<void>((resolve) => {
      reached = resolve;
    });

    let gated = false;
    const findByID = req.frogbot.findByID.bind(req.frogbot);

    const spy = vi.spyOn(req.frogbot, 'findByID').mockImplementation(async (args) => {
      if (!gated && (args as { select?: { lastOutcome?: boolean } }).select?.lastOutcome) {
        gated = true;
        reached();
        await gate;
      }

      return findByID(args as never);
    });

    const released = releaseTurn({ req, claim: first!, state: 'idle', outcome: 'completed' });

    await atGate;

    expect(await claimTurn({ req, chatId: child.id, from: 'idle' })).toBeDefined();

    open();
    await released;
    spy.mockRestore();

    expect(await stored(child.id)).toMatchObject({ status: 'working', lastOutcome: 'completed' });
  });

  it('keeps its status through any other update, and ignores one its owner writes over REST', async () => {
    const parent = await serverChat({ title: 'Plan the release' });
    const child = await serverChat({
      title: 'Close the ticket',
      parentChat: parent.id,
      kind: 'thread',
      status: 'working',
    });

    await booted.frogbot.update({
      collection: chatsSlug,
      id: child.id,
      data: { title: 'Close T-1', status: 'done', lastOutcome: 'completed' },
      overrideAccess: true,
    });

    expect(await stored(child.id)).toMatchObject({ title: 'Close T-1', status: 'working' });

    const response = await fetch(`${booted.baseUrl}/api/${chatsSlug}/${child.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'done', lastOutcome: 'completed', kind: null }),
    });

    expect(response.status).toBe(200);
    expect(await stored(child.id)).toMatchObject({ status: 'working', kind: 'thread' });
  });

  it('stops its turn once its owner trashes it directly', async () => {
    const child = await thread(await serverChat({ title: 'Plan the release' }));
    const claim = await claimTurn({
      req: await booted.frogbot.createRequest({}),
      chatId: child.id,
      from: 'idle',
    });

    const response = await fetch(`${booted.baseUrl}/api/${chatsSlug}/${child.id}?trash=true`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ deletedAt: new Date().toISOString() }),
    });

    expect(response.status).toBe(200);

    await vi.waitFor(async () => {
      const turn = await booted.frogbot.findByID({
        collection: turnsSlug,
        id: String(child.id),
        depth: 0,
        overrideAccess: true,
      });

      expect(turn).toMatchObject({ attempt: claim!.attempt, stopRequestedAt: expect.any(String) });
    });
  });

  it('goes to Trash with its parent while its turn keeps writing its row', async () => {
    const parent = await serverChat({ title: 'Plan the release' });
    const child = await thread(parent);
    const claim = await claimTurn({
      req: await booted.frogbot.createRequest({}),
      chatId: child.id,
      from: 'idle',
    });

    const heartbeats = (async () => {
      for (let beat = 0; beat < 20; beat += 1) {
        await booted.payload.db.updateOne({
          collection: turnsSlug,
          where: { id: { equals: String(child.id) } },
          data: { leaseUntil: new Date(Date.now() + 60_000).toISOString() },
        });
      }
    })();

    await booted.frogbot.update({
      collection: chatsSlug,
      id: parent.id,
      data: { deletedAt: new Date().toISOString() },
      overrideAccess: true,
    });

    await heartbeats;

    const trashed = (await booted.frogbot.findByID({
      collection: chatsSlug,
      id: child.id,
      depth: 0,
      trash: true,
      overrideAccess: true,
    })) as Chat;

    expect(trashed.deletedAt).toBeTruthy();

    await vi.waitFor(async () =>
      expect(
        await booted.frogbot.findByID({
          collection: turnsSlug,
          id: String(child.id),
          depth: 0,
          overrideAccess: true,
        }),
      ).toMatchObject({ attempt: claim!.attempt, stopRequestedAt: expect.any(String) }),
    );
  });

  it('goes to Trash with its parent and stops working, and comes back with it without starting', async () => {
    const parent = await serverChat({ title: 'Plan the release' });
    const child = await thread(parent);
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });

    model.respond({ text: 'Working on it.', hold });

    const running = send(approverAgentSlug, { chatId: child.id, prompt: 'Close T-1.' });

    await vi.waitFor(async () => expect((await stored(child.id)).status).toBe('working'));
    await vi.waitFor(() => expect(model.requests).toHaveLength(1));

    const response = await fetch(`${booted.baseUrl}/api/${chatsSlug}/${parent.id}?trash=true`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ deletedAt: new Date().toISOString() }),
    });

    expect(response.status).toBe(200);

    const trashed = () =>
      booted.frogbot.findByID({
        collection: chatsSlug,
        id: child.id,
        depth: 0,
        trash: true,
        overrideAccess: true,
      }) as Promise<Chat>;

    await vi.waitFor(async () =>
      expect(await trashed()).toMatchObject({ status: 'stopped', lastOutcome: 'stopped' }),
    );

    release();
    await running;

    expect((await trashed()).deletedAt).toBeTruthy();

    const requests = model.requests.length;

    await booted.frogbot.update({
      collection: chatsSlug,
      id: parent.id,
      data: { deletedAt: null },
      trash: true,
      overrideAccess: true,
    });

    const restored = await stored(child.id);

    expect([restored.status, restored.deletedAt ?? null]).toEqual(['stopped', null]);
    await expect(
      findTurnState({ req: await booted.frogbot.createRequest({}), chatId: child.id }),
    ).resolves.toBe('idle');
    expect(model.requests).toHaveLength(requests);
  });

  it('lets its person write to it, but no consult', async () => {
    const child = await thread(await serverChat({ title: 'Plan the release' }));

    model.respond({ text: 'On it.' });

    const written = await send(approverAgentSlug, { chatId: child.id, prompt: 'Go on.' });

    expect(written.status).toBe(200);
    expect(written.body).toMatchObject({ status: 'completed' });
  });
});
