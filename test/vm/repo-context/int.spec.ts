import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type BootedFrogBot, bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { startStubChatModel, type StubChatModel } from '../../__helpers/shared/StubChatModel.js';
import { testPort } from '../../__helpers/shared/testPorts.js';

const over = { prompt_tokens: 3_700, completion_tokens: 5 };
const tooLong = {
  error: {
    status: 400,
    body: { error: { code: 'context_length_exceeded', message: 'Too long.' } },
  },
};

describe('repository context before a coding turn', () => {
  let app: BootedFrogBot;
  let model: StubChatModel;
  let headers: Record<string, string>;

  beforeAll(async () => {
    model = await startStubChatModel(testPort(3978));
    app = await bootFrogBot(fileURLToPath(new URL('.', import.meta.url)), 'vm-repo-context');
    await clearAndSeed(app.frogbot, 'empty');

    headers = await signIn('coder@example.com');
  });

  afterAll(async () => {
    await app?.shutdown();
    await model?.close();
  });

  beforeEach(() => model.reset());

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function signIn(email: string): Promise<Record<string, string>> {
    const person = { email, password: 'frogbot-test-password' };

    await app.frogbot.create({ collection: 'users', data: person, overrideAccess: true });

    const login = await app.restClient.post<{ token: string }>('/api/users/login', person);

    if (login.status !== 200) throw new Error('Could not sign in the repository test user.');

    return { Authorization: 'JWT ' + login.body.token };
  }

  function turn(slug: string, chatId?: number | string, as = headers) {
    return app.restClient.post<{ chatId: number | string; detail?: string }>(
      '/api/agents/' + slug,
      { prompt: 'Update the project.', ...(chatId === undefined ? {} : { chatId }) },
      { headers: as },
    );
  }

  it('shows each scoped rule once before a direct edit and on later reads, with one boot and one scan', async () => {
    const start = vi.spyOn(app.frogbot.config.vm!, 'start');
    const list = vi.spyOn(app.frogbot.vm.files, 'list');
    const read = (id: string) => ({
      toolCalls: [{ id, name: 'read', input: { path: 'api/item.ts' } }],
    });

    model.respond(
      {
        toolCalls: [
          {
            id: 'first',
            name: 'edit',
            input: { path: 'web/item.ts', oldString: 'before', newString: 'after' },
          },
        ],
      },
      read('second'),
      { text: 'Done.' },
      read('third'),
      { text: 'Read.' },
    );

    const first = await turn('coder');

    expect(first.status, first.body.detail).toBe(200);
    expect((await turn('coder', first.body.chatId)).status).toBe(200);
    expect(start).toHaveBeenCalledTimes(1);
    expect(list.mock.calls.filter(([{ path }]) => path === '.')).toHaveLength(1);
    expect(model.requests).toHaveLength(5);

    for (const request of model.requests) {
      const sent = JSON.stringify(request.messages);

      for (const token of ['workspace-rules', 'api-rules', 'web-rules']) {
        expect(sent.split(token)).toHaveLength(2);
      }
    }

    const { docs } = await app.frogbot.vm.find({
      contextRef: { collection: 'chats', id: first.body.chatId },
    });

    expect(docs).toHaveLength(1);

    const id = docs[0].id;
    const file = await app.frogbot.vm.files.read({ id, path: 'web/item.ts' });

    expect(await new Response(file.body).text()).toBe('after');

    await app.frogbot.vm.files.write({
      id,
      path: 'api/AGENTS.md',
      body: Buffer.from('revised-rules'),
    });

    model.respond(read('fourth'), { text: 'Read again.' });

    expect((await turn('coder', first.body.chatId)).status).toBe(200);
    expect(JSON.stringify(model.requests.at(-1)?.messages)).toContain('revised-rules');
  });

  it.each([
    { trigger: 'estimate', usage: over, rejection: [] },
    { trigger: 'overflow', usage: undefined, rejection: [tooLong] },
  ])(
    'refreshes workspace rules on the first request after $trigger compaction',
    async ({ usage, rejection }) => {
      const start = vi.spyOn(app.frogbot.config.vm!, 'start');
      const list = vi.spyOn(app.frogbot.vm.files, 'list');

      model.respond({ text: 'Ready.', usage });

      const first = await turn('coder');
      const chatId = first.body.chatId;
      const { docs } = await app.frogbot.vm.find({
        contextRef: { collection: 'chats', id: chatId },
      });

      await app.frogbot.vm.files.write({
        id: docs[0].id,
        path: 'api/AGENTS.md',
        body: Buffer.from('new-checkout-rules'),
      });

      model.respond(
        ...rejection,
        { toolCalls: [{ id: 'check', name: 'read', input: { path: 'api/item.ts' } }] },
        { text: 'Checked.' },
        { text: 'Done.' },
      );

      expect((await turn('coder', chatId)).status).toBe(200);
      expect((await turn('coder', chatId)).status).toBe(200);
      expect(model.summaryRequests).toHaveLength(1);
      expect(JSON.stringify(model.summaryRequests)).not.toContain('workspace-rules');
      expect(model.requests).toHaveLength(4 + rejection.length);

      for (const request of model.requests.slice(-3)) {
        const sent = JSON.stringify(request.messages);

        expect(sent).toContain('<conversation-checkpoint>');
        expect(sent).not.toContain('api-rules');

        for (const token of ['workspace-rules', 'new-checkout-rules', 'web-rules']) {
          expect(sent.split(token), token).toHaveLength(2);
        }
      }

      expect(start).toHaveBeenCalledTimes(1);
      expect(list.mock.calls.filter(([{ path }]) => path === '.')).toHaveLength(2);
    },
  );

  it('names the VM problem when the rules cannot be read again after a compaction', async () => {
    model.respond({ text: 'Ready.', usage: over });

    const first = await turn('coder');
    const { docs } = await app.frogbot.vm.find({
      contextRef: { collection: 'chats', id: first.body.chatId },
    });

    await app.frogbot.vm.stop({ id: docs[0].id });

    model.respond({ text: 'Done.' });

    vi.spyOn(app.frogbot.vm, 'start').mockRejectedValue(
      Object.assign(new Error('The VM is still stopping.'), {
        name: 'FrogBotError',
        code: 'vm.busy',
        status: 503,
      }),
    );

    const second = await turn('coder', first.body.chatId);

    expect(second.body.detail).toContain('The VM is still stopping.');
    expect(second.body.detail).not.toContain('The summary request did not complete.');
  });

  it('keeps both repos through repeated compaction, including during a tool loop', async () => {
    model.respond(
      { text: 'Ready.' },
      {
        toolCalls: [{ id: 'first-read', name: 'read', input: { path: 'web/item.ts' } }],
        usage: over,
      },
      { text: 'Checked.', usage: over },
      { text: 'Done.' },
    );

    const {
      body: { chatId },
    } = await turn('coder');

    expect((await turn('coder', chatId)).status).toBe(200);
    expect((await turn('coder', chatId)).status).toBe(200);
    expect(model.summaryRequests).toHaveLength(2);
    expect(JSON.stringify(model.summaryRequests[1])).toContain('Update the existing checkpoint');
    expect(JSON.stringify(model.summaryRequests)).not.toContain('workspace-rules');
    expect(model.requests).toHaveLength(4);

    for (const request of model.requests.slice(2)) {
      const sent = JSON.stringify(request.messages);

      expect(sent.split('<conversation-checkpoint>')).toHaveLength(2);
      expect(sent.split('Update the project.')).toHaveLength(2);

      for (const token of ['workspace-rules', 'api-rules', 'web-rules']) {
        expect(sent.split(token), token).toHaveLength(2);
      }
    }
  });

  it.each(['web', 'disabled', 'denied', 'plain'])('leaves %s chats lazy', async (slug) => {
    const count = (await app.frogbot.vm.find({})).docs.length;

    model.respond({ text: 'Hi.', usage: over }, { text: 'Still here.' });
    model.respondTitle({ text: 'Hi.', usage: over }, { text: 'Still here.' });

    const first = await turn(slug);

    expect(first.status).toBe(200);
    expect((await turn(slug, first.body.chatId)).status).toBe(200);
    expect(model.summaryRequests).toHaveLength(1);
    expect((await app.frogbot.vm.find({})).docs).toHaveLength(count);
  });

  it('answers someone who may not use a VM, and starts none', async () => {
    const count = (await app.frogbot.vm.find({})).docs.length;

    model.respond({ text: 'Hi.' });

    const { status, body } = await turn('public', undefined, {});

    expect(status, body.detail).toBe(200);
    expect((await app.frogbot.vm.find({})).docs).toHaveLength(count);
  });

  it('keeps a failed first send in the same chat and never replays it as a success', async () => {
    const start = vi
      .spyOn(app.frogbot.config.vm!, 'start')
      .mockRejectedValueOnce(new Error('host offline'));

    const path = '/api/agents/coder';
    const send = { prompt: 'Update the project.', clientNonce: 'startup-1' };
    model.respond({ text: 'Recovered.' });

    const failed = await app.restClient.post(path, send, { headers });

    expect(failed.status).toBeGreaterThanOrEqual(400);

    const chatId = failed.headers.get('x-frogbot-chat-id');

    expect.soft(chatId).toBeTruthy();
    expect.soft(failed.headers.get('x-frogbot-turn-id')).toBeTruthy();

    for (const accept of ['application/json', 'text/event-stream']) {
      const retry = await app.restClient.post(path, send, { headers: { ...headers, accept } });

      expect.soft(retry.status).toBe(409);
      expect.soft(retry.body).toMatchObject({ code: 'turn.not-running' });
      expect.soft(retry.headers.get('x-frogbot-chat-id')).toBe(chatId);
    }

    expect(start).toHaveBeenCalledTimes(1);
    expect(model.requests).toHaveLength(0);
    expect(chatId).toBeTruthy();

    const resumed = await app.restClient.post<{ chatId: number | string; text: string }>(
      path,
      { ...send, chatId, clientNonce: 'startup-2' },
      { headers },
    );

    expect(resumed.status).toBe(200);
    expect(String(resumed.body.chatId)).toBe(chatId);
    expect(resumed.body.text).toBe('Recovered.');
    expect(model.requests).toHaveLength(1);
  });
});
