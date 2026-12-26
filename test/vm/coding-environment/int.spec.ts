import { fileURLToPath } from 'node:url';

import { type FrogBot, frogbotError } from 'frogbot';
import type { BashResult } from 'frogbot/tools';
import { bash } from 'frogbot/tools';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { broken, environments, picked, usersSlug } from './shared.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));

type User = NonNullable<Parameters<FrogBot['vm']['get']>[0]['user']>;

describe("a chat's VM", () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBot;
  let owner: User;
  let calls = 0;

  async function createChat(parentChat?: string): Promise<string> {
    const chat = await frogbot.create({
      collection: 'chats',
      data: {
        title: 'Fix the build',
        ...(parentChat ? { parentChat: Number(parentChat), kind: 'consult' } : {}),
      },
      user: owner,
      overrideAccess: true,
    });

    return String(chat.id);
  }

  async function trash(id: string, deletedAt: string | null = new Date().toISOString()) {
    await frogbot.update({
      collection: 'chats',
      id,
      data: { deletedAt },
      trash: true,
      overrideAccess: true,
    });
  }

  async function run(slug: string, chatId: string): Promise<BashResult> {
    const req = await frogbot.createRequest({});

    req.user = owner;
    calls += 1;

    return (await bash().execute(
      { command: 'echo' },
      {
        req,
        agent: { slug, runId: 'run-1', toolCallId: `call-${calls}`, chatId },
        overrideAccess: false,
      },
    )) as BashResult;
  }

  function adapter() {
    return frogbot.config.vm!;
  }

  async function chatVMs(id: string) {
    return (await frogbot.vm.find({ contextRef: { collection: 'chats', id } })).docs;
  }

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
    frogbot = booted.frogbot;
  });

  afterAll(async () => {
    await booted?.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(frogbot, 'empty');

    const user = await frogbot.create({
      collection: usersSlug,
      data: { email: 'coder@example.com', password: 'frogbot-test-password' },
      overrideAccess: true,
    });

    owner = { ...user, collection: usersSlug };
    picked.value = 'python';
    broken.create = false;
    broken.start = false;
    broken.destroy = false;
    broken.offline = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts from the agent's environment, by name or from its function", async () => {
    const [named, chosen, bare] = [await createChat(), await createChat(), await createChat()];

    await run('coder', named);
    await run('picker', chosen);
    await run('plain', bare);

    expect((await chatVMs(named))[0]).toMatchObject({
      environment: 'node-web',
      machine: environments['node-web'],
      state: 'running',
    });
    expect((await chatVMs(chosen))[0]).toMatchObject({ environment: 'python' });
    expect((await chatVMs(bare))[0]).toMatchObject({ environment: null, machine: {} });
  });

  it('starts from the name of an environment object a function returns', async () => {
    const chat = await createChat();

    picked.value = { name: 'node-web', image: 'read by a plugin' };

    await run('picker', chat);

    expect((await chatVMs(chat))[0]).toMatchObject({
      environment: 'node-web',
      machine: environments['node-web'],
    });
  });

  it('refuses a function that returns no name, before any VM exists', async () => {
    const chat = await createChat();

    for (const value of [{ image: 'node:22' }, '', 3]) {
      picked.value = value;

      await expect(run('picker', chat)).rejects.toMatchObject({ code: 'vm.invalid' });
    }

    expect(await chatVMs(chat)).toHaveLength(0);
  });

  it('deletes the VMs of earlier attempts whose machine was never made', async () => {
    const chat = await createChat();

    broken.create = true;

    await expect(run('coder', chat)).rejects.toThrow('The image is gone.');
    await expect(run('coder', chat)).rejects.toThrow('The image is gone.');
    expect(await chatVMs(chat)).toHaveLength(1);

    broken.create = false;
    await run('coder', chat);

    expect((await chatVMs(chat)).map(({ state }) => state)).toEqual(['running']);
  });

  it('never swaps a VM that has work in it for an empty one when it fails to boot', async () => {
    const chat = await createChat();

    await run('coder', chat);

    const [made] = await chatVMs(chat);

    await frogbot.vm.stop({ id: made.id });

    await frogbot.update({
      collection: 'vms',
      id: made.id,
      data: { state: 'failed', stateReason: 'The host is full.' },
      overrideAccess: true,
    });

    broken.start = true;

    await expect(run('coder', chat)).rejects.toThrow('The host is full.');

    broken.start = false;
    await run('coder', chat);

    expect((await chatVMs(chat)).map(({ id, state }) => ({ id, state }))).toEqual([
      { id: made.id, state: 'running' },
    ]);
  });

  it('starts a paused VM whose memory is lost, with its files', async () => {
    const chat = await createChat();

    await run('coder', chat);

    const [made] = await chatVMs(chat);
    const vm = adapter();

    await frogbot.vm.pause({ id: made.id });

    vi.spyOn(vm, 'resume').mockImplementation(async (ref) => {
      await vm.stop(ref);

      throw frogbotError('vm.not-running', "The machine's memory was lost while it was paused.");
    });

    await run('coder', chat);

    expect(await chatVMs(chat)).toMatchObject([
      { id: made.id, binding: made.binding, state: 'running' },
    ]);
  });

  it('replaces a VM whose machine is gone once, and says its files are gone before it runs anything', async () => {
    const chat = await createChat();

    await run('coder', chat);

    const [made] = await chatVMs(chat);

    expect(made.state).toBe('running');

    await adapter().destroy({ vmId: made.id, binding: made.binding! });

    const lost = { code: 'request.rejected', message: expect.stringContaining("wasn't pushed") };
    const calls = await Promise.allSettled([run('coder', chat), run('coder', chat)]);

    expect(calls).toEqual([
      { status: 'rejected', reason: expect.objectContaining(lost) },
      { status: 'rejected', reason: expect.objectContaining(lost) },
    ]);

    await expect(run('coder', chat)).resolves.toMatchObject({ exit: 0 });

    const after = await chatVMs(chat);

    expect(after).toHaveLength(2);
    expect(after.find(({ id }) => id === made.id)).toMatchObject({ state: 'lost' });
    expect(after.find(({ id }) => id !== made.id)).toMatchObject({
      environment: 'node-web',
      state: 'running',
    });
  });

  it('still says the files are gone when the machine was lost while the VM was off, and its replacement first fails to boot', async () => {
    const chat = await createChat();

    await run('coder', chat);

    const [made] = await chatVMs(chat);

    await frogbot.vm.stop({ id: made.id });
    await adapter().destroy({ vmId: made.id, binding: made.binding! });

    broken.start = true;

    await expect(run('coder', chat)).rejects.toThrow("wasn't pushed");

    broken.start = false;

    await expect(run('coder', chat)).resolves.toMatchObject({ exit: 0 });
    expect(await chatVMs(chat)).toHaveLength(2);
  });

  it("never replaces a VM because its server can't be reached", async () => {
    const chat = await createChat();

    await run('coder', chat);
    broken.offline = true;

    await expect(run('coder', chat)).rejects.toMatchObject({ code: 'vm.unreachable' });

    broken.offline = false;

    await expect(run('coder', chat)).resolves.toMatchObject({ exit: 0 });
    expect(await chatVMs(chat)).toHaveLength(1);
  });

  it('makes a new VM when a failed VM has lost its machine', async () => {
    const chat = await createChat();

    await run('coder', chat);

    const [made] = await chatVMs(chat);

    await adapter().destroy({ vmId: made.id, binding: made.binding! });

    await frogbot.update({
      collection: 'vms',
      id: made.id,
      data: { state: 'failed', stateReason: 'The host is full.' },
      overrideAccess: true,
    });

    await expect(run('coder', chat)).rejects.toThrow("wasn't pushed");

    await run('coder', chat);

    const states = Object.fromEntries((await chatVMs(chat)).map(({ id, state }) => [id, state]));

    expect(states[made.id]).toBe('lost');
    expect(Object.values(states).filter((state) => state === 'running')).toHaveLength(1);
  });

  it('stops when its chat is trashed, comes back with it, and refuses calls once it is deleted', async () => {
    const id = await createChat();

    await run('coder', id);

    const [original] = await chatVMs(id);

    await trash(id);

    expect(await chatVMs(id)).toMatchObject([{ id: original.id, state: 'stopped' }]);
    await expect(run('coder', id)).rejects.toMatchObject({ code: 'request.rejected' });
    expect(await chatVMs(id)).toMatchObject([{ id: original.id, state: 'stopped' }]);

    await trash(id, null);
    await run('coder', id);

    expect(await chatVMs(id)).toMatchObject([{ id: original.id, state: 'running' }]);

    await frogbot.delete({ collection: 'chats', id, overrideAccess: true });

    await expect(run('coder', id)).rejects.toMatchObject({ code: 'request.rejected' });
    expect(await chatVMs(id)).toHaveLength(0);
  });

  it("stops with the parent chat when it belongs to a consulted agent's chat", async () => {
    const parent = await createChat();
    const consult = await createChat(parent);

    await run('coder', consult);
    await trash(parent);

    expect(await chatVMs(consult)).toMatchObject([{ state: 'stopped' }]);
  });

  it('never keeps a chat out of the trash because its machine is already gone', async () => {
    const id = await createChat();

    await run('coder', id);

    const [made] = await chatVMs(id);

    await adapter().destroy({ vmId: made.id, binding: made.binding! });
    await trash(id);

    expect(await chatVMs(id)).toMatchObject([{ state: 'lost' }]);
  });

  it('leaves no VM running when its chat goes while the VM starts', async () => {
    const [trashed, deleted] = [await createChat(), await createChat()];
    const create = frogbot.vm.create.bind(frogbot.vm);
    const creating = vi.spyOn(frogbot.vm, 'create');

    creating.mockImplementationOnce(async (args) => {
      await trash(trashed);

      return create(args);
    });

    await expect(run('coder', trashed)).rejects.toMatchObject({ code: 'request.rejected' });
    expect(await chatVMs(trashed)).toMatchObject([{ state: 'stopped' }]);

    creating.mockImplementationOnce(async (args) => {
      await frogbot.delete({ collection: 'chats', id: deleted, overrideAccess: true });

      return create(args);
    });

    await expect(run('coder', deleted)).rejects.toMatchObject({ code: 'request.rejected' });
    expect(await chatVMs(deleted)).toHaveLength(0);
  });

  it('leaves a VM it shares alone when its chat goes while the VM starts', async () => {
    const other = await createChat();
    const [trashed, deleted] = [await createChat(), await createChat()];
    const remove = (id: string) =>
      frogbot.delete({ collection: 'chats', id, overrideAccess: true });

    for (const [chat, leave] of [
      [trashed, trash],
      [deleted, remove],
    ] as const) {
      const shared = await frogbot.vm.create({
        user: owner,
        contextRefs: [chat, other].map((id) => ({ collection: 'chats', id })),
      });

      const start = frogbot.vm.start.bind(frogbot.vm);

      vi.spyOn(frogbot.vm, 'start').mockImplementationOnce(async (args) => {
        await leave(chat);

        return start(args);
      });

      await expect(run('coder', chat)).rejects.toMatchObject({ code: 'request.rejected' });
      expect(await frogbot.vm.inspect({ id: shared.id })).toMatchObject({ state: 'running' });

      await frogbot.vm.delete({ id: shared.id });
    }
  });

  it('does not start the VM again for a command that was running when its chat was trashed', async () => {
    const id = await createChat();

    await run('coder', id);

    const exec = frogbot.vm.exec.run.bind(frogbot.vm.exec);

    vi.spyOn(frogbot.vm.exec, 'run').mockImplementationOnce(async function* (args) {
      await trash(id);
      yield* exec(args);
    });

    await expect(run('coder', id)).rejects.toMatchObject({ code: 'request.rejected' });
    expect(await chatVMs(id)).toMatchObject([{ state: 'stopped' }]);
  });

  it("fails the chat's delete when its VM fails to delete, so nothing is left running", async () => {
    const chat = await createChat();

    await run('coder', chat);

    broken.destroy = true;

    await expect(
      frogbot.delete({ collection: 'chats', id: chat, overrideAccess: true }),
    ).rejects.toThrow('The host is unreachable.');
    expect(await chatVMs(chat)).toHaveLength(1);

    broken.destroy = false;
    await frogbot.delete({ collection: 'chats', id: chat, overrideAccess: true });

    expect(await chatVMs(chat)).toHaveLength(0);
  });

  it('is deleted with its chat, unless it belongs to something else too', async () => {
    const [chat, other] = [await createChat(), await createChat()];

    await run('coder', chat);
    await run('coder', other);

    const shared = await frogbot.vm.create({
      contextRefs: [
        { collection: 'chats', id: chat },
        { collection: 'projects', id: 'p1' },
      ],
    });

    await frogbot.delete({ collection: 'chats', id: chat, overrideAccess: true });

    expect((await chatVMs(chat)).map(({ id }) => id)).toEqual([shared.id]);
    expect(await chatVMs(other)).toHaveLength(1);
  });
});
