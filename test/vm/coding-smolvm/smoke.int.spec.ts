import { fileURLToPath } from 'node:url';

import type { SavedEnvironment, SavedEnvironmentInput } from '@frogbotai/plugin-environments';
import type { FrogBot } from 'frogbot';
import type { BashBackground, BashOutputResult, BashResult, ReadText } from 'frogbot/tools';
import { bash, bashKill, bashOutput, edit, read, write } from 'frogbot/tools';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));

type Ctx = Parameters<ReturnType<typeof bash>['execute']>[1];

describe.skipIf(!process.env.SMOLVM_URL)('coding tools on a real smolvm server', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBot;
  let user: Ctx['req']['user'];
  let calls = 0;
  let chatId: string;

  async function ctx(): Promise<Ctx> {
    const req = await frogbot.createRequest({});

    req.user = user;
    calls += 1;

    return {
      req,
      agent: { slug: 'coder', runId: 'smoke', toolCallId: `call-${calls}`, chatId },
      overrideAccess: false,
    };
  }

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
    frogbot = booted.frogbot;
  }, 120_000);

  afterAll(async () => {
    await booted?.shutdown();
  }, 120_000);

  beforeEach(async () => {
    await clearAndSeed(frogbot, 'empty');

    const created = await frogbot.create({
      collection: 'users',
      data: { email: 'smoke@example.com', password: 'frogbot-test-password' },
      overrideAccess: true,
    });

    user = { ...created, collection: 'users' } as Ctx['req']['user'];
    const chat = await frogbot.create({
      collection: 'chats',
      data: { user: created.id },
      overrideAccess: true,
    });

    chatId = String(chat.id);
  }, 120_000);

  afterEach(async () => {
    const { docs } = await frogbot.vm.find({ contextRef: { collection: 'chats', id: chatId } });

    await Promise.all(docs.map(({ id }) => frogbot.vm.delete({ id })));
  }, 120_000);

  it('starts a saved revision chosen before an edit and keeps it across a restart', async () => {
    const login = await booted.restClient.post<{ token: string }>('/api/users/login', {
      email: 'smoke@example.com',
      password: 'frogbot-test-password',
    });

    const save = async (input: SavedEnvironmentInput) => {
      const response = await booted.restClient.post<{ environment: SavedEnvironment }>(
        '/api/environments',
        input,
        { headers: { Authorization: `JWT ${login.body.token}` } },
      );

      expect(response.status).toBe(200);

      return response.body.environment;
    };

    const selected = await save({
      name: 'Store',
      image: 'buildpack-deps:bookworm-scm',
      cpus: 1,
      memoryMb: 1024,
      diskGb: 10,
      source: 'blank',
      repo: '',
      branch: '',
      setup: 'echo once >> /workspace/setup-log',
      start: '',
      env: { BUILD_LABEL: 'first' },
      setupNetwork: 'none',
      network: 'none',
      hosts: [],
      secrets: [],
    });

    await frogbot.update({
      collection: 'chats',
      id: chatId,
      data: { environmentKey: selected.key },
      overrideAccess: true,
    });

    const other = await save({ ...selected, env: { BUILD_LABEL: 'second' } });

    expect(other.key).not.toBe(selected.key);

    const inspect = async () =>
      (await bash().execute(
        { command: 'echo "$BUILD_LABEL"; cat /workspace/setup-log' },
        await ctx(),
      )) as BashResult;

    expect(await inspect()).toMatchObject({ exit: 0, output: 'first\nonce\n' });

    const { docs } = await frogbot.vm.find({ contextRef: { collection: 'chats', id: chatId } });

    expect(docs).toHaveLength(1);
    expect(docs[0].environment).toBe(selected.key);

    await frogbot.vm.stop({ id: docs[0].id });

    expect(await inspect()).toMatchObject({ exit: 0, output: 'first\nonce\n' });
  }, 180_000);

  it('runs commands, in the foreground and the background, in the chat VM it creates', async () => {
    const ran = (await bash().execute(
      { command: 'echo hello && echo oops >&2 && exit 3' },
      await ctx(),
    )) as BashResult;

    expect(ran).toMatchObject({ exit: 3, truncated: false });
    expect(ran.output).toContain('hello');
    expect(ran.output).toContain('oops');

    const { docs } = await frogbot.vm.find({ contextRef: { collection: 'chats', id: chatId } });

    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ state: 'running' });

    const done = (await bash().execute(
      { command: 'echo started; sleep 1; echo finished', background: true },
      await ctx(),
    )) as BashBackground;

    let polled: BashOutputResult | undefined;
    let output = '';

    for (let tries = 0; tries < 30 && polled?.running !== false; tries += 1) {
      polled = await bashOutput().execute(
        { shellId: done.shellId, after: polled?.next ?? 0 },
        await ctx(),
      );

      output += polled.output;
    }

    expect(polled).toMatchObject({ running: false, exit: 0 });
    expect(output).toBe('started\nfinished\n');

    const server = (await bash().execute(
      { command: 'sleep 600', background: true },
      await ctx(),
    )) as BashBackground;

    await bashKill().execute({ shellId: server.shellId }, await ctx());

    const killed = await bashOutput().execute({ shellId: server.shellId }, await ctx());

    expect(killed.running).toBe(false);
  }, 300_000);

  it('writes, reads and edits a file in the same VM', async () => {
    await write().execute(
      { path: '/tmp/smoke/app.ts', content: 'const a = 1;\nconst b = 2;\n' },
      await ctx(),
    );

    await expect(
      edit().execute(
        { path: '/tmp/smoke/app.ts', oldString: 'const b = 2;', newString: 'const b = 3;' },
        await ctx(),
      ),
    ).resolves.toEqual({ path: '/tmp/smoke/app.ts', replacements: 1 });

    const shown = (await read().execute({ path: '/tmp/smoke/app.ts' }, await ctx())) as ReadText;

    expect(shown.lines.join('\n')).toContain('const b = 3;');

    const cat = (await bash().execute(
      { command: 'cat /tmp/smoke/app.ts' },
      await ctx(),
    )) as BashResult;

    expect(cat.output).toBe('const a = 1;\nconst b = 3;\n');
  }, 300_000);
});
