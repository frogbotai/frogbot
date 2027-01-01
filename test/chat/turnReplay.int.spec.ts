import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { UIMessage, UIMessageChunk } from 'ai';
import { readUIMessageStream } from 'ai';
import { findTurnState, TURN_EVENT_TIMING } from 'frogbot/test';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import {
  approverAgentSlug,
  builderAgentSlug,
  buildGate,
  buildSignals,
  chatsSlug,
  messagesSlug,
  modelPort,
  turnEventsSlug,
  turnsSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Chunk = UIMessageChunk & { data?: { turnId?: string } };

type Reader = {
  response: Response;
  readUntil: (done: (chunks: Chunk[]) => boolean) => Promise<Chunk[]>;
};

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

function reader(response: Response): Reader {
  const stream = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let events = '';

  return {
    response,
    readUntil: async (done) => {
      while (!done(chunksOf(events))) {
        const next = await stream.read();

        if (next.done) break;

        events += next.value;
      }

      return chunksOf(events);
    },
  };
}

async function rebuild(chunks: Chunk[]): Promise<UIMessage | undefined> {
  let message: UIMessage | undefined;

  for await (const next of readUIMessageStream({
    stream: new ReadableStream<UIMessageChunk>({
      start: (controller) => {
        chunks.forEach((chunk) => controller.enqueue(chunk));
        controller.close();
      },
    }),
  })) {
    message = next;
  }

  return message;
}

const has = (type: string) => (chunks: Chunk[]) => chunks.some((chunk) => chunk.type === type);

const textOf = (chunks: Chunk[]) =>
  chunks.flatMap((chunk) => (chunk.type === 'text-delta' ? [chunk.delta] : [])).join('');

describe('chat turns: replay and retry safety', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-turn-replay');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  afterEach(() => {
    model.reset();
    buildSignals.length = 0;
    delete buildGate.hold;
    delete buildGate.started;
    TURN_EVENT_TIMING.graceMs = 30_000;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  function post(route: string, body: unknown, accept = 'application/json') {
    return fetch(`${booted.baseUrl}/api${route}`, {
      method: 'POST',
      headers: { accept, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  function stream(chatId: string, agent = builderAgentSlug) {
    return fetch(`${booted.baseUrl}/api/agents/${agent}/chats/${chatId}/stream`, {
      headers: { accept: 'text/event-stream' },
    });
  }

  async function startBuild(body: Record<string, unknown> = {}, replyHold?: Promise<void>) {
    const gate = deferred();

    buildGate.hold = gate.promise;

    model.respond(
      { toolCalls: [{ id: 'call-build', name: 'run_build', input: {} }] },
      { text: 'Done.', ...(replyHold ? { hold: replyHold } : {}) },
    );

    const live = reader(
      await post(
        `/agents/${builderAgentSlug}`,
        { prompt: 'Run the build.', ...body },
        'text/event-stream',
      ),
    );

    await live.readUntil(has('data-tool-output'));

    return { ...live, gate, chatId: live.response.headers.get('x-frogbot-chat-id')! };
  }

  async function turnState(chatId: string) {
    return findTurnState({ req: await booted.frogbot.createRequest({}), chatId });
  }

  async function logCount(chatId: string) {
    const { totalDocs } = await booted.frogbot.find({
      collection: turnEventsSlug,
      where: { chat: { equals: chatId } },
      depth: 0,
      overrideAccess: true,
    });

    return totalDocs;
  }

  async function messages(chatId: string) {
    const { docs } = await booted.frogbot.find({
      collection: messagesSlug,
      where: { chat: { equals: chatId } },
      sort: 'createdAt',
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return docs as unknown as Array<{ id: string; role: string; parts: UIMessage['parts'] }>;
  }

  describe('GET …/stream', () => {
    it('replays a reply in progress from its first chunk, then follows it, nothing doubled', async () => {
      const build = await startBuild();
      const replay = reader(await stream(build.chatId));

      expect(replay.response.status).toBe(200);
      expect(replay.response.headers.get('content-type')).toContain('text/event-stream');

      const early = await replay.readUntil(has('data-tool-output'));

      expect(early[0]).toMatchObject({ type: 'data-turn' });
      expect(early.find(({ type }) => type === 'start')).toBeDefined();

      build.gate.resolve();

      const live = await build.readUntil(() => false);
      const replayed = await replay.readUntil(() => false);

      expect(replayed).toEqual(live);

      const message = await rebuild(replayed);

      expect(message?.parts.filter(({ type }) => type === 'tool-run_build')).toHaveLength(1);
      expect(
        message?.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(''),
      ).toBe('Done.');
    });

    it('answers 204 when no reply is in progress', async () => {
      model.respond({ text: 'Hi.' });

      const done = await post(`/agents/${builderAgentSlug}`, { prompt: 'Hi.' });
      const { chatId } = (await done.json()) as { chatId: string };

      expect((await stream(chatId)).status).toBe(204);
    });

    it("lets only the chat's owner replay and stop it", async () => {
      const signIn = async (email: string) => {
        const data = { email, password: crypto.randomUUID() };

        await booted.frogbot.create({ collection: 'users', data, overrideAccess: true });

        const { token } = (await (await post('/users/login', data)).json()) as { token: string };

        return { 'content-type': 'application/json', Authorization: `JWT ${token}` };
      };

      const owner = await signIn('owner@testing.invalid');
      const stranger = await signIn('stranger@testing.invalid');
      const agentUrl = `${booted.baseUrl}/api/agents/${builderAgentSlug}`;
      const gate = deferred();

      buildGate.hold = gate.promise;
      onTestFinished(gate.resolve);

      model.respond(
        { toolCalls: [{ id: 'call-build', name: 'run_build', input: {} }] },
        { text: 'Done.' },
      );

      const live = reader(
        await fetch(agentUrl, {
          method: 'POST',
          headers: { ...owner, accept: 'text/event-stream' },
          body: JSON.stringify({ prompt: 'Run the build.' }),
        }),
      );

      await live.readUntil(has('data-tool-output'));

      const chat = `${agentUrl}/chats/${live.response.headers.get('x-frogbot-chat-id')}`;
      const body = JSON.stringify({ turnId: live.response.headers.get('x-frogbot-turn-id') });

      const ask = async (headers: Record<string, string>) => [
        (await fetch(`${chat}/stream`, { headers })).status,
        (await fetch(`${chat}/stop`, { method: 'POST', headers, body })).status,
      ];

      expect(await ask(stranger)).toEqual([404, 404]);
      expect(await ask(owner)).toEqual([200, 202]);

      gate.resolve();
      await live.readUntil(() => false);
    });

    it('refuses a chat the caller cannot read', async () => {
      expect((await stream('missing-chat')).status).toBe(404);
    });

    it('gives a replaying tab the end of the reply when a queued message runs next', async () => {
      const next = deferred();
      const build = await startBuild();

      model.respond({ text: 'Queued answer.', hold: next.promise });

      const queued = await post(`/agents/${builderAgentSlug}`, {
        chatId: build.chatId,
        prompt: 'Then this.',
        delivery: 'queue',
      });

      expect(queued.status).toBe(202);

      const replay = reader(await stream(build.chatId));

      expect(replay.response.status).toBe(200);

      await replay.readUntil(has('data-tool-output'));
      build.gate.resolve();

      const live = await build.readUntil(() => false);
      const replayed = await replay.readUntil(() => false);

      next.resolve();

      expect(textOf(live)).toBe('Done.');
      expect(replayed.some(({ type }) => type === 'finish')).toBe(true);
      expect(textOf(replayed)).toBe('Done.');

      await vi.waitFor(async () => expect(await turnState(build.chatId)).toBe('idle'), {
        timeout: 10_000,
      });
    });

    it('replays a reply continued after an approval, with the answer shown', async () => {
      model.respond({
        toolCalls: [{ id: 'call-close', name: 'close_ticket', input: { ticket: 'T-1' } }],
      });

      const paused = (await (
        await post(`/agents/${approverAgentSlug}`, { prompt: 'Close T-1.' })
      ).json()) as { chatId: string; status: string };

      expect(paused.status).toBe('awaiting-input');
      expect((await stream(paused.chatId, approverAgentSlug)).status).toBe(204);

      const hold = deferred();

      model.respond({ text: 'Closed it.', hold: hold.promise });

      const settled = post(`/agents/${approverAgentSlug}/chats/${paused.chatId}/settle`, {
        toolCallId: 'call-close',
        approved: true,
      });

      await vi.waitFor(() => expect(model.requests).toHaveLength(2), { timeout: 10_000 });

      const replay = reader(await stream(paused.chatId, approverAgentSlug));

      expect(replay.response.status).toBe(200);

      const middle = await rebuild(await replay.readUntil(has('tool-output-available')));
      const tool = middle?.parts.find(({ type }) => type === 'tool-close_ticket');

      expect(tool).toMatchObject({ state: 'output-available', approval: { approved: true } });

      hold.resolve();
      await settled;

      const message = await rebuild(await replay.readUntil(() => false));
      const saved = (await messages(paused.chatId)).at(-1)!;

      expect(message?.id).toBe(saved.id);
      expect(message?.parts.filter(({ type }) => type === 'tool-close_ticket')).toHaveLength(1);
      expect(message?.parts.filter(({ type }) => type === 'step-start')).toHaveLength(
        saved.parts.filter(({ type }) => type === 'step-start').length,
      );
      expect(message?.parts.find(({ type }) => type === 'text')).toMatchObject({
        text: 'Closed it.',
      });
    });
  });

  describe('the log', () => {
    it('is deleted once the turn has been idle for the grace period', async () => {
      TURN_EVENT_TIMING.graceMs = 100;

      const build = await startBuild();

      expect(await logCount(build.chatId)).toBeGreaterThan(0);

      build.gate.resolve();
      await build.readUntil(() => false);

      await vi.waitFor(async () => expect(await logCount(build.chatId)).toBe(0), {
        timeout: 5_000,
      });
    });

    it('is swept when an expired lease is recovered', async () => {
      const build = await startBuild();

      await booted.frogbot.update({
        collection: turnsSlug,
        id: build.chatId,
        data: { leaseUntil: new Date(Date.now() - 1_000).toISOString(), attempt: 'gone' },
        overrideAccess: true,
      });

      expect(await turnState(build.chatId)).toBe('idle');
      expect(await logCount(build.chatId)).toBe(0);
      expect((await stream(build.chatId)).status).toBe(204);

      build.gate.resolve();
      await build.readUntil(() => false);
    });

    it('is deleted with its chat', async () => {
      model.respond({
        toolCalls: [{ id: 'call-close', name: 'close_ticket', input: { ticket: 'T-1' } }],
      });

      const paused = await post(
        `/agents/${approverAgentSlug}`,
        { prompt: 'Close T-1.' },
        'text/event-stream',
      );

      const chatId = paused.headers.get('x-frogbot-chat-id')!;

      await paused.text();
      await vi.waitFor(async () => expect(await turnState(chatId)).toBe('awaiting'));

      expect(await logCount(chatId)).toBeGreaterThan(0);

      await booted.frogbot.delete({ collection: chatsSlug, id: chatId, overrideAccess: true });

      expect(await logCount(chatId)).toBe(0);
    });

    it('is swept when a reconnect sees the expired lease', async () => {
      const build = await startBuild();

      await booted.frogbot.update({
        collection: turnsSlug,
        id: build.chatId,
        data: { leaseUntil: new Date(Date.now() - 1_000).toISOString() },
        overrideAccess: true,
      });

      expect((await stream(build.chatId)).status).toBe(204);
      expect(await logCount(build.chatId)).toBe(0);

      build.gate.resolve();
      await build.readUntil(() => false);
    });

    it('writes nothing for a writer whose turn was replaced', async () => {
      const build = await startBuild();

      await booted.frogbot.update({
        collection: turnsSlug,
        id: build.chatId,
        data: { attempt: 'someone-else' },
        overrideAccess: true,
      });

      let before = -1;

      await vi.waitFor(
        async () => {
          const count = await logCount(build.chatId);
          const settled = count === before;

          before = count;

          expect(settled).toBe(true);
        },
        { interval: 2 * TURN_EVENT_TIMING.flushMs },
      );

      build.gate.resolve();
      await build.readUntil(() => false);

      expect(await logCount(build.chatId)).toBe(before);
    });
  });

  describe('clientNonce', () => {
    it('answers a retried send with the existing turn instead of an edit', async () => {
      model.respond({ text: 'First answer.' });

      const first = (await (
        await post(`/agents/${builderAgentSlug}`, { prompt: 'Hello.', clientNonce: 'send-1' })
      ).json()) as { chatId: string; text: string };

      expect(first.text).toBe('First answer.');

      model.respond({ text: 'Second answer.' });

      const second = (await (
        await post(`/agents/${builderAgentSlug}`, {
          prompt: 'Follow up.',
          chatId: first.chatId,
          clientNonce: 'send-2',
        })
      ).json()) as { text: string };

      expect(second.text).toBe('Second answer.');

      const before = await messages(first.chatId);
      const firstUser = before[0];

      const retry = await post(`/agents/${builderAgentSlug}`, {
        messages: [{ id: firstUser.id, role: 'user', parts: firstUser.parts }],
        chatId: first.chatId,
        clientNonce: 'send-1',
      });

      expect(retry.status).toBe(200);
      expect(await retry.json()).toMatchObject({
        status: 'completed',
        chatId: first.chatId,
        text: 'First answer.',
      });
      expect((await messages(first.chatId)).map(({ id }) => id)).toEqual(
        before.map(({ id }) => id),
      );
      expect(model.requests).toHaveLength(2);
    });

    it("answers a retried send with that send's turn, not a later one still running", async () => {
      model.respond({ text: 'First answer.' });

      const first = (await (
        await post(`/agents/${builderAgentSlug}`, { prompt: 'Hello.', clientNonce: 'send-1' })
      ).json()) as { chatId: string };

      const build = await startBuild({ chatId: first.chatId, clientNonce: 'send-2' });
      const retry = { prompt: 'Hello.', chatId: first.chatId, clientNonce: 'send-1' };
      const streamed = reader(
        await post(`/agents/${builderAgentSlug}`, retry, 'text/event-stream'),
      );

      const json = await post(`/agents/${builderAgentSlug}`, retry);

      expect(json.status).toBe(200);
      expect(await json.json()).toMatchObject({ status: 'completed', text: 'First answer.' });
      expect(await streamed.readUntil(() => false)).toEqual([]);

      build.gate.resolve();
      await build.readUntil(() => false);
    });

    it('answers a retried send as running while a steer it took is still being answered', async () => {
      const hold = deferred();
      const build = await startBuild({ clientNonce: 'send-a' }, hold.promise);

      const steer = await post(`/agents/${builderAgentSlug}`, {
        chatId: build.chatId,
        prompt: 'Keep it short.',
        delivery: 'steer',
      });

      expect(steer.status).toBe(202);

      build.gate.resolve();
      await vi.waitFor(() => expect(model.requests).toHaveLength(2));

      const retry = await post(`/agents/${builderAgentSlug}`, {
        prompt: 'Run the build.',
        chatId: build.chatId,
        clientNonce: 'send-a',
      });

      expect(retry.status).toBe(202);
      expect(await retry.json()).toMatchObject({ status: 'running' });

      hold.resolve();
      await build.readUntil(() => false);
    });

    it("does not answer a retried failed send with a later send's reply", async () => {
      model.respond({ error: { status: 400, body: { error: { message: 'Bad request.' } } } });

      const failed = await post(
        `/agents/${builderAgentSlug}`,
        { prompt: 'First.', clientNonce: 'fails-1' },
        'text/event-stream',
      );

      const chatId = failed.headers.get('x-frogbot-chat-id')!;

      await failed.text();

      expect((await messages(chatId)).map(({ role }) => role)).toEqual(['user']);

      model.respond({ text: 'Answer to the second send.' });

      await (
        await post(`/agents/${builderAgentSlug}`, {
          prompt: 'Second.',
          chatId,
          clientNonce: 'second-1',
        })
      ).text();

      const retry = await post(`/agents/${builderAgentSlug}`, {
        prompt: 'First.',
        chatId,
        clientNonce: 'fails-1',
      });

      expect(retry.status).toBe(200);
      expect(await retry.json()).toMatchObject({ status: 'completed', text: '' });
      expect(model.requests).toHaveLength(2);
    });

    it("does not replay a later send's reply for a retried earlier send that failed", async () => {
      model.respond({ error: { status: 400, body: { error: { message: 'Bad request.' } } } });

      const failed = await post(
        `/agents/${builderAgentSlug}`,
        { prompt: 'First.', clientNonce: 'fails-2' },
        'text/event-stream',
      );

      const chatId = failed.headers.get('x-frogbot-chat-id')!;

      await failed.text();

      const build = await startBuild({ chatId, clientNonce: 'build-2' });
      const retry = { prompt: 'First.', chatId, clientNonce: 'fails-2' };
      const streamed = reader(
        await post(`/agents/${builderAgentSlug}`, retry, 'text/event-stream'),
      );

      const json = await post(`/agents/${builderAgentSlug}`, retry);

      expect(json.status).toBe(200);
      expect(await json.json()).toMatchObject({ status: 'completed', text: '' });

      const replayed = streamed.readUntil(() => false);

      build.gate.resolve();
      await build.readUntil(() => false);

      expect((await replayed).some(({ type }) => type === 'data-tool-output')).toBe(false);
    });

    it('keeps a nonce to the agent it was sent to', async () => {
      model.respond({ text: 'Builder answer.' }, { text: 'Approver answer.' });

      await post(`/agents/${builderAgentSlug}`, { prompt: 'Hello.', clientNonce: 'shared' });

      const other = await post(`/agents/${approverAgentSlug}`, {
        prompt: 'Hello.',
        clientNonce: 'shared',
      });

      expect(other.status).toBe(200);
      expect(await other.json()).toMatchObject({ text: 'Approver answer.' });
    });

    it('runs one turn when a first send is retried while it is still being saved', async () => {
      model.respond({ text: 'Only answer.' }, { text: 'Second answer.' });

      const body = { prompt: 'Run once.', clientNonce: 'twice' };
      const create = booted.frogbot.create.bind(booted.frogbot);
      const saving = deferred();
      const save = deferred();

      const saves = vi.spyOn(booted.frogbot, 'create').mockImplementation(async (args) => {
        if (args.collection === chatsSlug) {
          saving.resolve();
          await save.promise;
        }

        return create(args);
      });

      onTestFinished(() => saves.mockRestore());

      const first = post(`/agents/${builderAgentSlug}`, body);

      await saving.promise;

      const retry = post(`/agents/${builderAgentSlug}`, body);

      setTimeout(save.resolve, 100);

      const [sent, retried] = (await Promise.all(
        (await Promise.all([first, retry])).map((response) => response.json()),
      )) as { chatId: string }[];

      expect(retried.chatId).toEqual(sent.chatId);
      expect(model.requests).toHaveLength(1);
      expect((await messages(sent.chatId)).map(({ role }) => role)).toEqual(['user', 'assistant']);
    });

    it('leaves no empty chat if a new send reuses a saved message ID without its chat ID', async () => {
      model.respond({ text: 'Only answer.' });
      const route = '/agents/' + builderAgentSlug;
      const body = {
        messages: [{ id: 'same-message', role: 'user', parts: [{ type: 'text', text: 'Hello.' }] }],
      };

      const first = await post(route, { ...body, clientNonce: 'new-a' });

      expect(first.status).toBe(200);

      const { chatId } = (await first.json()) as { chatId: string };

      const repeated = await post(route, { ...body, clientNonce: 'new-b' });

      expect(repeated.status).toBe(400);

      await repeated.text();
      const chats = await booted.frogbot.find({ collection: chatsSlug, overrideAccess: true });

      expect(chats.docs.map((doc) => String(doc.id))).toEqual([String(chatId)]);
      expect((await messages(chatId)).map(({ role }) => role)).toEqual(['user', 'assistant']);
      expect(model.requests).toHaveLength(1);
    });

    it('does not create a second chat for a retried first send', async () => {
      model.respond({ text: 'Only answer.' });

      const first = (await (
        await post(`/agents/${builderAgentSlug}`, { prompt: 'Hello.', clientNonce: 'new-1' })
      ).json()) as { chatId: string };

      const retry = (await (
        await post(`/agents/${builderAgentSlug}`, { prompt: 'Hello.', clientNonce: 'new-1' })
      ).json()) as { chatId: string; text: string };

      expect(retry).toMatchObject({ chatId: first.chatId, text: 'Only answer.' });
      expect(model.requests).toHaveLength(1);
    });

    it('replays the reply in progress for a retried event-stream send', async () => {
      const build = await startBuild({ clientNonce: 'build-1' });
      const retry = reader(
        await post(
          `/agents/${builderAgentSlug}`,
          { prompt: 'Run the build.', clientNonce: 'build-1' },
          'text/event-stream',
        ),
      );

      expect(retry.response.headers.get('x-frogbot-chat-id')).toBe(build.chatId);

      await retry.readUntil(has('data-tool-output'));
      build.gate.resolve();

      expect(await retry.readUntil(() => false)).toEqual(await build.readUntil(() => false));
      expect(await turnState(build.chatId)).toBe('idle');
      expect(model.requests).toHaveLength(2);
    });
  });
});
