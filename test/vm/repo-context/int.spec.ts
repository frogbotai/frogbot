import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type BootedFrogBot, bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { startStubChatModel, type StubChatModel } from '../../__helpers/shared/StubChatModel.js';
import { testPort } from '../../__helpers/shared/testPorts.js';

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

  it.each(['web', 'disabled', 'denied', 'plain'])('leaves %s chats lazy', async (slug) => {
    const count = (await app.frogbot.vm.find({})).docs.length;

    model.respond({ text: 'Hi.' });

    expect((await turn(slug)).status).toBe(200);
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
