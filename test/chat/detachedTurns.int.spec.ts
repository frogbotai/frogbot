import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { findTurnState } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import {
  approverAgentSlug,
  attachedBuilderAgentSlug,
  builderAgentSlug,
  buildGate,
  buildSignals,
  chatsSlug,
  messagesSlug,
  modelPort,
  turnsSlug,
  waiterAgentSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Chunk = {
  type: string;
  data?: { turnId?: string };
  errorText?: string;
  delta?: string;
};

type StoredPart = { type: string; state?: string; text?: string; output?: unknown };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

function chunksOf(events: string): Chunk[] {
  return events
    .split('\n')
    .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map((line) => JSON.parse(line.slice('data: '.length)) as Chunk);
}

describe('chat turns: detached turns, Stop and timeouts', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-detached-turns');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  afterEach(() => {
    model.reset();
    buildSignals.length = 0;
    delete buildGate.hold;
    delete buildGate.started;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  function post(route: string, body: unknown, init: RequestInit & { accept?: string } = {}) {
    return fetch(`${booted.baseUrl}/api${route}`, {
      ...init,
      method: 'POST',
      headers: {
        accept: init.accept ?? 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  async function startBuild(agent = builderAgentSlug, extra: Record<string, unknown> = {}) {
    const gate = deferred();
    const controller = new AbortController();

    buildGate.hold = gate.promise;

    model.respond(
      { toolCalls: [{ id: 'call-build', name: 'run_build', input: {} }] },
      { text: 'Done.' },
    );

    const response = await post(
      `/agents/${agent}`,
      { prompt: 'Run the build.', ...extra },
      { accept: 'text/event-stream', signal: controller.signal },
    );

    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let events = '';

    const readUntil = async (done: (chunks: Chunk[]) => boolean) => {
      while (!done(chunksOf(events))) {
        const next = await reader.read();

        if (next.done) break;

        events += next.value;
      }

      return chunksOf(events);
    };

    const chunks = await readUntil((all) => all.some(({ type }) => type === 'data-tool-output'));
    const chatId = response.headers.get('x-frogbot-chat-id')!;
    const turnId = chunks.find(({ type }) => type === 'data-turn')?.data?.turnId;

    return { response, controller, gate, chatId, turnId, readUntil };
  }

  async function serverCaughtUp() {
    await (await fetch(`${booted.baseUrl}/api/agents`)).text();
  }

  async function turnState(chatId: string) {
    return findTurnState({ req: await booted.frogbot.createRequest({}), chatId });
  }

  async function assistantParts(chatId: string): Promise<StoredPart[]> {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId }, role: { equals: 'assistant' } },
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return docs.flatMap((doc) => (doc as unknown as { parts: StoredPart[] }).parts);
  }

  async function queuedCount(chatId: string) {
    const { totalDocs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId }, status: { equals: 'queued' } },
      depth: 0,
      overrideAccess: true,
    });

    return totalDocs;
  }

  function stop(chatId: string, turnId: string | undefined, agent = builderAgentSlug) {
    return post(`/agents/${agent}/chats/${chatId}/stop`, { turnId });
  }

  describe('a deleted chat', () => {
    async function turnRows() {
      const { docs } = await booted.frogbot.find({
        collection: turnsSlug,
        depth: 0,
        overrideAccess: true,
      });

      return docs.map(({ id }) => id);
    }

    function setTrashed(chatId: string, deletedAt: string | null) {
      return booted.frogbot.update({
        collection: chatsSlug,
        id: chatId,
        data: { deletedAt },
        trash: true,
        overrideAccess: true,
      });
    }

    function deleteChat(chatId: string) {
      return booted.frogbot.delete({
        collection: chatsSlug,
        id: chatId,
        trash: true,
        overrideAccess: true,
      });
    }

    it('keeps its turn row through Trash and restore, and loses it when deleted for good', async () => {
      model.respond({ text: 'Hi.' });

      const chat = await booted.frogbot.create({
        collection: chatsSlug,
        data: { agent: builderAgentSlug, title: 'Greeting' },
        overrideAccess: true,
      });

      const id = String(chat.id);

      await (
        await post(`/agents/${builderAgentSlug}`, { prompt: 'Hello.', chatId: chat.id })
      ).text();

      await setTrashed(id, new Date().toISOString());

      expect(await turnRows()).toEqual([id]);

      await setTrashed(id, null);

      expect(await turnRows()).toEqual([id]);

      await deleteChat(id);
      await vi.waitFor(async () => expect(await turnRows()).toEqual([]));
    });

    it('leaves nothing behind when a turn was still running', async () => {
      const build = await startBuild();

      await deleteChat(build.chatId);
      build.gate.resolve();
      await build.readUntil(() => false).catch(() => undefined);
      await vi.waitFor(() => expect(buildSignals).toHaveLength(1));
      await serverCaughtUp();

      await vi.waitFor(async () => expect(await turnRows()).toEqual([]));

      expect(await assistantParts(build.chatId)).toEqual([]);
    });
  });

  describe('a closed tab', () => {
    it('keeps an event-stream turn running to a saved end, with a live req.signal', async () => {
      const build = await startBuild();

      expect(build.response.headers.get('x-frogbot-turn-id')).toBe(build.turnId);

      build.controller.abort();
      await serverCaughtUp();
      build.gate.resolve();

      await vi.waitFor(
        async () => {
          expect(await turnState(build.chatId)).toBe('idle');
          expect((await assistantParts(build.chatId)).map(({ text }) => text)).toContain('Done.');
        },
        { timeout: 10_000 },
      );

      expect(buildSignals).toEqual([false]);
      expect(model.requests).toHaveLength(2);
    });

    it('stops the turn with stopOnDisconnect: true', async () => {
      const build = await startBuild(attachedBuilderAgentSlug);

      build.controller.abort();

      await vi.waitFor(async () => expect(await turnState(build.chatId)).toBe('idle'), {
        timeout: 10_000,
      });

      build.gate.resolve();
      await vi.waitFor(() => expect(buildSignals).toHaveLength(1));

      expect(model.requests).toHaveLength(1);
      expect(
        (await assistantParts(build.chatId)).find(({ type }) => type === 'tool-run_build'),
      ).not.toMatchObject({ state: 'output-available' });
    });

    it('still aborts a JSON request when its client disconnects', async () => {
      const gate = deferred();
      const started = deferred();
      const controller = new AbortController();

      buildGate.hold = gate.promise;
      buildGate.started = started.resolve;

      model.respond(
        { toolCalls: [{ id: 'call-build', name: 'run_build', input: {} }] },
        { text: 'Done.' },
      );

      const response = post(
        `/agents/${builderAgentSlug}`,
        { prompt: 'Run the build.' },
        { signal: controller.signal },
      ).catch(() => undefined);

      await started.promise;
      controller.abort();
      await response;

      await vi.waitFor(async () => {
        const { docs } = await booted.frogbot.find({
          collection: turnsSlug,
          depth: 0,
          overrideAccess: true,
        });

        expect(docs.map(({ state }) => state)).toEqual(['idle']);
      });

      gate.resolve();
      await vi.waitFor(() => expect(buildSignals).toEqual([true]));

      expect(model.requests).toHaveLength(1);
    });

    it('completes a /settle continuation after its request closes', async () => {
      model.respond({
        toolCalls: [{ id: 'call-close', name: 'close_ticket', input: { ticket: 'T-1' } }],
      });

      const paused = (await (
        await post(`/agents/${approverAgentSlug}`, { prompt: 'Close T-1.' })
      ).json()) as { chatId: string; status: string };

      expect(paused.status).toBe('awaiting-input');

      const reply = deferred();
      const controller = new AbortController();

      model.respond({ text: 'Closed it.', hold: reply.promise });

      const settled = post(
        `/agents/${approverAgentSlug}/chats/${paused.chatId}/settle`,
        { toolCallId: 'call-close', approved: true },
        { signal: controller.signal },
      ).catch(() => undefined);

      await vi.waitFor(() => expect(model.requests).toHaveLength(2), { timeout: 10_000 });
      controller.abort();
      await settled;
      await serverCaughtUp();
      reply.resolve();

      await vi.waitFor(
        async () => {
          expect(await turnState(paused.chatId)).toBe('idle');
          expect((await assistantParts(paused.chatId)).map(({ text }) => text)).toContain(
            'Closed it.',
          );
        },
        { timeout: 10_000 },
      );
    });
  });

  describe('Stop', () => {
    it('ends the named turn and answers 202', async () => {
      const build = await startBuild();
      const response = await stop(build.chatId, build.turnId);

      expect(response.status).toBe(202);
      expect(await response.json()).toMatchObject({ status: 'stopping', turnId: build.turnId });

      await build.readUntil((chunks) => chunks.some(({ type }) => type === 'abort'));
      await vi.waitFor(async () => expect(await turnState(build.chatId)).toBe('idle'));
      build.gate.resolve();
      await vi.waitFor(() => expect(buildSignals).toHaveLength(1));

      expect(model.requests).toHaveLength(1);
      expect(
        (await assistantParts(build.chatId)).find(({ type }) => type === 'tool-run_build'),
      ).not.toMatchObject({ state: 'output-available' });
    });

    it('reaches a turn running on another instance within a second', async () => {
      const build = await startBuild();
      const startedAt = Date.now();

      await booted.frogbot.update({
        collection: turnsSlug,
        id: build.chatId,
        data: { stopRequestedAt: new Date().toISOString() },
        overrideAccess: true,
      });

      await build.readUntil((chunks) => chunks.some(({ type }) => type === 'abort'));

      expect(Date.now() - startedAt).toBeLessThan(1_000);

      build.gate.resolve();
    });

    it('refuses a stale turn id with 409 and the turn running now', async () => {
      model.respond({ text: 'First.' });

      const first = await post(
        `/agents/${builderAgentSlug}`,
        { prompt: 'Hi.' },
        { accept: 'text/event-stream' },
      );

      const firstTurn = chunksOf(await first.text()).find(({ type }) => type === 'data-turn')?.data
        ?.turnId;

      const chatId = first.headers.get('x-frogbot-chat-id')!;

      await vi.waitFor(async () => expect(await turnState(chatId)).toBe('idle'));

      const idle = await stop(chatId, firstTurn);

      expect(idle.status).toBe(409);
      expect(await idle.json()).toMatchObject({
        code: 'turn.not-running',
        data: { currentTurnId: null },
      });

      const second = await startBuild(builderAgentSlug, { chatId });

      expect(second.turnId).not.toBe(firstTurn);

      const stale = await stop(chatId, firstTurn);

      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ data: { currentTurnId: second.turnId } });

      second.gate.resolve();
      await second.readUntil(() => false);

      expect((await assistantParts(chatId)).map(({ text }) => text)).toContain('Done.');
    });

    it('holds the queue when a Stop from another instance lands just before the turn ends', async () => {
      const build = await startBuild();

      model.respond({ text: 'Queued reply.' });

      await post(`/agents/${builderAgentSlug}`, { prompt: 'And then this.', chatId: build.chatId });

      await booted.frogbot.update({
        collection: turnsSlug,
        where: { and: [{ id: { equals: build.chatId } }, { attempt: { equals: build.turnId } }] },
        data: { stopRequestedAt: new Date().toISOString() },
        overrideAccess: true,
      });

      build.gate.resolve();
      await build.readUntil(() => false);
      await vi.waitFor(async () => expect(await turnState(build.chatId)).toBe('idle'));
      await serverCaughtUp();

      expect(await queuedCount(build.chatId)).toBe(1);
      expect(model.requests.length).toBeLessThan(3);
    });

    it('holds the queue after a stopped turn', async () => {
      const build = await startBuild();

      model.respond({ text: 'Queued reply.' });

      const queued = await post(`/agents/${builderAgentSlug}`, {
        prompt: 'And then this.',
        chatId: build.chatId,
      });

      expect(queued.status).toBe(202);
      expect(await queuedCount(build.chatId)).toBe(1);

      await stop(build.chatId, build.turnId);
      await vi.waitFor(async () => expect(await turnState(build.chatId)).toBe('idle'));
      build.gate.resolve();
      await vi.waitFor(() => expect(buildSignals).toHaveLength(1));
      await serverCaughtUp();

      expect(await queuedCount(build.chatId)).toBe(1);
      expect(model.requests).toHaveLength(1);
    });

    it('runs a message sent after Stop when the stopped turn ends, before the ones it held', async () => {
      const build = await startBuild();

      model.respond({ text: 'Queued reply.' });

      await post(`/agents/${builderAgentSlug}`, { prompt: 'And then this.', chatId: build.chatId });

      await booted.frogbot.update({
        collection: turnsSlug,
        where: { and: [{ id: { equals: build.chatId } }, { attempt: { equals: build.turnId } }] },
        data: { stopRequestedAt: new Date().toISOString() },
        overrideAccess: true,
      });

      const sent = await post(`/agents/${builderAgentSlug}`, {
        prompt: 'Do this instead.',
        chatId: build.chatId,
      });

      expect(sent.status).toBe(202);

      model.respond({ text: 'Held reply.' });
      build.gate.resolve();
      await build.readUntil(() => false);

      const prompts = () =>
        model.requests
          .map(({ messages }) =>
            JSON.stringify(messages)
              .match(/(Do this instead|And then this)\./g)
              ?.at(-1),
          )
          .filter(Boolean);

      await vi.waitFor(
        async () => {
          expect(prompts()).toEqual(['Do this instead.', 'And then this.']);
          expect(await queuedCount(build.chatId)).toBe(0);
          expect(await turnState(build.chatId)).toBe('idle');
        },
        { timeout: 5_000 },
      );
    });

    it('refuses with 409 a turn whose lease expired', async () => {
      const build = await startBuild();

      await booted.frogbot.update({
        collection: turnsSlug,
        id: build.chatId,
        data: { leaseUntil: new Date(Date.now() - 1_000).toISOString() },
        overrideAccess: true,
      });

      const response = await stop(build.chatId, build.turnId);

      build.gate.resolve();

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'turn.not-running' });

      await build.readUntil(() => false);
    });

    it('holds the queue after Stop ends an agent.generate chat turn', async () => {
      model.respond({ text: 'Hi.' });

      const first = await post(`/agents/${builderAgentSlug}`, { prompt: 'Hi.' });
      const { chatId } = (await first.json()) as { chatId: string };
      const gate = deferred();
      const started = deferred();

      buildGate.hold = gate.promise;
      buildGate.started = started.resolve;

      model.respond(
        { toolCalls: [{ id: 'call-build', name: 'run_build', input: {} }] },
        { text: 'Done.' },
      );

      const generated = booted.frogbot.agents[builderAgentSlug]
        .generate({
          req: await booted.frogbot.createRequest({}),
          chatId,
          prompt: 'Run the build.',
        })
        .catch((error: unknown) => error);

      await started.promise;

      const turn = (await booted.frogbot.findByID({
        collection: turnsSlug,
        id: String(chatId),
        depth: 0,
        overrideAccess: true,
      })) as unknown as { attempt: string };

      model.respond({ text: 'Queued reply.' });

      const queued = await post(`/agents/${builderAgentSlug}`, {
        prompt: 'And then this.',
        chatId,
      });

      expect(queued.status).toBe(202);
      expect((await stop(chatId, turn.attempt)).status).toBe(202);

      gate.resolve();
      await generated;
      await vi.waitFor(async () => expect(await turnState(chatId)).toBe('idle'));
      await serverCaughtUp();

      expect(await queuedCount(chatId)).toBe(1);
      expect(JSON.stringify(model.requests.map(({ messages }) => messages))).not.toContain(
        'And then this.',
      );
    });
  });

  describe('timeouts', () => {
    async function runWait(input: { ms: number; heartbeat?: boolean }) {
      model.respond(
        { toolCalls: [{ id: 'call-wait', name: 'wait', input }] },
        { text: 'Done waiting.' },
      );

      const response = await post(
        `/agents/${waiterAgentSlug}`,
        { prompt: 'Wait.' },
        { accept: 'text/event-stream' },
      );

      return chunksOf(await response.text());
    }

    it('stops a turn whose tool stays silent past toolIdleTimeoutMs', async () => {
      const startedAt = Date.now();
      const chunks = await runWait({ ms: 4_000 });

      expect(Date.now() - startedAt).toBeLessThan(3_500);
      expect(chunks.find(({ type }) => type === 'error')?.errorText).toContain(
        'no output or heartbeat',
      );
      expect(model.requests).toHaveLength(1);
    });

    it('names turn.timed-out in the streamed error part', async () => {
      const chunks = await runWait({ ms: 4_000 });

      expect(JSON.stringify(chunks.find(({ type }) => type === 'error'))).toContain(
        'turn.timed-out',
      );
    });

    it('keeps an approved tool that calls ctx.heartbeat() past idleTimeoutMs', async () => {
      model.respond({
        toolCalls: [
          { id: 'call-wait', name: 'approved_wait', input: { ms: 2_500, heartbeat: true } },
        ],
      });

      const paused = (await (
        await post(`/agents/${waiterAgentSlug}`, { prompt: 'Wait.' })
      ).json()) as { chatId: string; status: string };

      expect(paused.status).toBe('awaiting-input');

      model.respond({ text: 'Done waiting.' });

      const settled = await post(`/agents/${waiterAgentSlug}/chats/${paused.chatId}/settle`, {
        toolCallId: 'call-wait',
        approved: true,
      });

      expect(settled.status).toBe(200);
      expect(await settled.json()).toMatchObject({ status: 'completed', text: 'Done waiting.' });
    });

    it('keeps a turn whose tool calls ctx.heartbeat()', async () => {
      const chunks = await runWait({ ms: 2_000, heartbeat: true });

      expect(chunks.some(({ type }) => type === 'error')).toBe(false);
      expect(
        chunks
          .filter(({ type }) => type === 'text-delta')
          .map(({ delta }) => delta)
          .join(''),
      ).toBe('Done waiting.');
    });
  });
});
