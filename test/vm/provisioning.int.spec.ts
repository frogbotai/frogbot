import { fileURLToPath } from 'node:url';

import type { FrogBotInstance } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { policy, usersSlug, vm } from './shared.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));

const encoder = new TextEncoder();

function gate(): { open: () => void; opened: Promise<void> } {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));

  return { open, opened };
}

describe('frogbot.vm provisioning', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;

  async function createUser(email: string) {
    const user = await frogbot.create({
      collection: usersSlug,
      data: { email, password: 'frogbot-test-password' },
      overrideAccess: true,
    });

    return { ...user, collection: usersSlug } as unknown as NonNullable<
      Parameters<FrogBotInstance['vm']['get']>[0]['user']
    >;
  }

  async function failedRecord(user?: Awaited<ReturnType<typeof createUser>>) {
    vi.spyOn(vm, 'create').mockRejectedValueOnce(new Error('lost'));
    vi.spyOn(vm, 'lookup').mockRejectedValueOnce(new Error('network blip'));

    await frogbot.vm.create(user ? { user, overrideAccess: false } : {}).catch(() => undefined);

    const [record] = (await frogbot.vm.find({})).docs;

    expect(record).toMatchObject({ state: 'failed', binding: null });

    return record?.id ?? '';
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
  });

  afterEach(() => {
    delete policy.read;
    delete policy.write;
    vi.restoreAllMocks();
  });

  it('find() returns the caller’s own VM even when newer VMs of others fill the page', async () => {
    const ada = await createUser('ada-find@example.com');
    const ben = await createUser('ben-find@example.com');
    const mine = await frogbot.vm.create({ user: ben, overrideAccess: false });

    for (let i = 0; i < 3; i += 1) await frogbot.vm.create({ user: ada, overrideAccess: false });

    policy.read = () => false;

    const page = await frogbot.vm.find({ user: ben, overrideAccess: false, limit: 2 });

    expect(page.docs.map(({ id }) => id)).toEqual([mine.id]);
    expect(page.hasNextPage).toBe(false);
  });

  it('find() pages over the VMs the caller may read', async () => {
    const ada = await createUser('ada-pages@example.com');
    const ben = await createUser('ben-pages@example.com');
    const shared: string[] = [];

    for (let i = 0; i < 3; i += 1) {
      shared.unshift((await frogbot.vm.create({ user: ada, overrideAccess: false })).id);
      await frogbot.vm.create({ user: ada, overrideAccess: false, environment: 'private' });
    }

    policy.read = ({ vm: each }) => each.environment !== 'private';

    const asBen = { user: ben, overrideAccess: false, limit: 2 } as const;
    const first = await frogbot.vm.find(asBen);
    const second = await frogbot.vm.find({ ...asBen, page: 2 });

    expect(first.docs.map(({ id }) => id)).toEqual(shared.slice(0, 2));
    expect(first.hasNextPage).toBe(true);
    expect(second.docs.map(({ id }) => id)).toEqual(shared.slice(2));
    expect(second.hasNextPage).toBe(false);
  });

  it('exec.run kills the command when the signal aborts during start', async () => {
    const { id } = await frogbot.vm.create({});

    await frogbot.vm.start({ id });

    const controller = new AbortController();
    const original = vm.connect.bind(vm);

    vi.spyOn(vm, 'connect').mockImplementation(async (ref) => {
      const driver = await original(ref);

      return {
        ...driver,
        exec: {
          ...driver.exec,
          start: async (args) => {
            await driver.exec.start(args);
            controller.abort();
          },
        },
      };
    });

    const run = async () => {
      for await (const _ of frogbot.vm.exec.run({
        id,
        execId: 'slow',
        command: 'sleep 30',
        signal: controller.signal,
      })) {
        void _;
      }
    };

    await expect(run()).rejects.toThrow();

    const sessions = await frogbot.vm.exec.list({ id });

    expect(sessions.find(({ execId }) => execId === 'slow')?.running).toBe(false);

    await frogbot.vm.delete({ id });
  });

  it('exec.run ends when its signal aborts and the driver never connects', async () => {
    const { id } = await frogbot.vm.create({});

    await frogbot.vm.start({ id });

    const answer = gate();
    const connect = vm.connect.bind(vm);

    vi.spyOn(vm, 'connect').mockImplementationOnce(async (ref) => {
      await answer.opened;

      return connect(ref);
    });

    const events = frogbot.vm.exec.run({ id, command: 'true', signal: AbortSignal.timeout(50) });

    await expect(events[Symbol.asyncIterator]().next()).rejects.toMatchObject({
      name: 'TimeoutError',
    });

    answer.open();
    await frogbot.vm.delete({ id });
  });

  it('exec.run ends when its signal aborts and the host never answers its start, and kills it if it did start', async () => {
    const { id } = await frogbot.vm.create({});

    await frogbot.vm.start({ id });

    const answer = gate();
    const killed = gate();
    const original = vm.connect.bind(vm);

    vi.spyOn(vm, 'connect').mockImplementation(async (ref) => {
      const driver = await original(ref);

      return {
        ...driver,
        exec: {
          ...driver.exec,
          start: async (args) => {
            await answer.opened;
            await driver.exec.start(args);
          },
          kill: async (args) => {
            await driver.exec.kill(args);
            killed.open();
          },
        },
      };
    });

    const events = frogbot.vm.exec.run({
      id,
      execId: 'unanswered',
      command: 'sleep 30',
      signal: AbortSignal.timeout(50),
    });

    await expect(events[Symbol.asyncIterator]().next()).rejects.toMatchObject({
      name: 'TimeoutError',
    });

    answer.open();
    await killed.opened;

    const sessions = await frogbot.vm.exec.list({ id });

    expect(sessions.find(({ execId }) => execId === 'unanswered')?.running).toBe(false);

    await frogbot.vm.delete({ id });
  });

  it('a failed branch never turns into a fresh, empty machine on next use', async () => {
    const source = await frogbot.vm.create({});

    await frogbot.vm.start({ id: source.id, branchable: true });
    await frogbot.vm.files.write({ id: source.id, path: 'kept.txt', body: encoder.encode('k') });

    vi.spyOn(vm, 'branch').mockRejectedValueOnce(new Error('branch failed'));

    await expect(frogbot.vm.branch({ id: source.id })).rejects.toThrow('branch failed');

    const copy = (await frogbot.vm.find({})).docs.find(({ id }) => id !== source.id);

    expect(copy).toMatchObject({ state: 'failed', binding: null });

    const machines = vm.simulate.machines();

    await expect(frogbot.vm.start({ id: copy?.id ?? '' })).rejects.toMatchObject({
      code: 'vm.failed',
    });
    await expect(
      frogbot.vm.files.stat({ id: copy?.id ?? '', path: 'kept.txt' }),
    ).rejects.toMatchObject({ code: 'vm.failed' });
    expect(vm.simulate.machines()).toBe(machines);

    await frogbot.vm.delete({ id: copy?.id ?? '' });
    await frogbot.vm.delete({ id: source.id });
  });

  it('calls on a VM whose create is still in flight share it and make no second machine', async () => {
    const ada = await createUser('ada-flight@example.com');
    const ben = await createUser('ben-flight@example.com');
    const before = vm.simulate.machines();
    const original = vm.create.bind(vm);
    const release = gate();
    const checked = { read: gate(), write: gate() };
    let n = 0;
    let entered!: (vmId: string) => void;
    const inCreate = new Promise<string>((resolve) => (entered = resolve));

    vi.spyOn(vm, 'create').mockImplementation(async (args) => {
      const call = (n += 1);

      if (call === 1) {
        entered(args.vmId);
        await release.opened;
      }

      return original({ ...args, vmId: `${args.vmId}-${call}` });
    });

    policy.read = () => (checked.read.open(), true);
    policy.write = () => (checked.write.open(), true);

    const creating = frogbot.vm.create({ user: ada, overrideAccess: false });
    const id = await inCreate;
    const asBen = { id, user: ben, overrideAccess: false };
    const reading = frogbot.vm.files.stat({ ...asBen, path: '.' });
    const writing = frogbot.vm.files.write({ ...asBen, path: 'a.txt', body: encoder.encode('a') });

    await Promise.all([checked.read.opened, checked.write.opened]);
    release.open();
    await creating;

    await expect(reading).rejects.toMatchObject({ code: 'vm.not-running' });
    await expect(writing).rejects.toMatchObject({ code: 'vm.not-running' });

    expect(vm.simulate.machines()).toBe(before + 1);

    await frogbot.vm.delete({ id });
  });

  it('delete while create is in flight leaves no machine behind', async () => {
    const ada = await createUser('ada-delete@example.com');
    const ben = await createUser('ben-delete@example.com');
    const checked = gate();
    const before = vm.simulate.machines();
    const original = vm.create.bind(vm);
    const release = gate();
    let entered!: (vmId: string) => void;
    const inCreate = new Promise<string>((resolve) => (entered = resolve));

    vi.spyOn(vm, 'create').mockImplementationOnce(async (args) => {
      entered(args.vmId);
      await release.opened;

      return original(args);
    });

    policy.write = () => (checked.open(), true);

    const creating = frogbot.vm
      .create({ user: ada, overrideAccess: false })
      .catch((error: unknown) => error);

    const id = await inCreate;
    const deleting = frogbot.vm.delete({ id, user: ben, overrideAccess: false });

    await checked.opened;
    release.open();
    await deleting;
    await creating;

    expect((await frogbot.vm.find({})).docs).toHaveLength(0);
    expect(vm.simulate.machines()).toBe(before);
  });

  it('a read-only non-owner reading an unbound VM does not make a machine', async () => {
    const ada = await createUser('ada-unbound@example.com');
    const ben = await createUser('ben-unbound@example.com');
    const id = await failedRecord(ada);
    const machines = vm.simulate.machines();
    const create = vi.spyOn(vm, 'create');

    create.mockClear();
    policy.read = () => true;

    const asBen = { id, user: ben, overrideAccess: false };

    await frogbot.vm.files.stat({ ...asBen, path: '.' }).catch(() => undefined);
    await frogbot.vm.files.list({ ...asBen, path: '.' }).catch(() => undefined);
    await frogbot.vm.exec.list(asBen).catch(() => undefined);

    expect(create).not.toHaveBeenCalled();
    expect(vm.simulate.machines()).toBe(machines);
    expect((await frogbot.vm.get({ id })).binding).toBeNull();
  });

  it('inspect asks the host about a VM that has no machine saved, and finds the one it made', async () => {
    const original = vm.create.bind(vm);

    vi.spyOn(vm, 'create').mockImplementationOnce(async (args) => {
      await original(args);

      throw new Error('answer lost');
    });

    const lookup = vi.spyOn(vm, 'lookup').mockRejectedValue(new Error('host offline'));

    await expect(frogbot.vm.create({})).rejects.toThrow('answer lost');

    const id = (await frogbot.vm.find({})).docs[0]?.id ?? '';

    await expect(frogbot.vm.inspect({ id })).rejects.toThrow('host offline');
    expect(await frogbot.vm.get({ id })).toMatchObject({ state: 'failed', binding: null });

    lookup.mockRestore();

    expect(await frogbot.vm.inspect({ id })).toMatchObject({
      state: 'stopped',
      binding: expect.any(Object),
    });

    await frogbot.vm.delete({ id });
  });

  it('inspect leaves a VM without a machine as it is', async () => {
    const id = await failedRecord();

    expect(await frogbot.vm.inspect({ id })).toMatchObject({ state: 'failed', binding: null });

    await frogbot.vm.delete({ id });
  });

  it('a read on a VM still provisioning with no attempt running is refused', async () => {
    const record = await frogbot.vm.create({});

    await vm.destroy({ vmId: record.id, binding: record.binding });

    await frogbot.update({
      collection: 'vms' as never,
      id: record.id,
      data: { state: 'provisioning', binding: null },
      overrideAccess: true,
    });

    const machines = vm.simulate.machines();

    await expect(frogbot.vm.files.stat({ id: record.id, path: '.' })).rejects.toMatchObject({
      code: 'vm.provisioning',
    });
    expect(vm.simulate.machines()).toBe(machines);

    await Promise.all([frogbot.vm.start({ id: record.id }), frogbot.vm.start({ id: record.id })]);

    expect(vm.simulate.machines()).toBe(machines + 1);

    await frogbot.vm.delete({ id: record.id });
  });

  it('does not turn an interrupted branch into a blank machine', async () => {
    const user = await createUser('owner@example.test');
    const api = frogbot.vm;
    const access = { user, overrideAccess: false };
    const source = await api.create(access);
    const call = { ...access, id: source.id };
    await api.start({ ...call, branchable: true });
    await api.files.write({ ...call, path: 'client.txt', body: encoder.encode('client') });
    const copy = await api.branch(call);
    const child = { ...call, id: copy.id };
    await vm.destroy({ vmId: copy.id, binding: copy.binding });

    await frogbot.db.updateOne({
      collection: 'vms',
      id: copy.id,
      data: { state: 'provisioning', binding: null },
    });

    const before = vm.simulate.machines();

    await expect(api.start(child)).rejects.toMatchObject({ code: 'vm.failed' });
    expect(vm.simulate.machines()).toBe(before);
    expect(await api.files.stat({ ...call, path: 'client.txt' })).not.toBeNull();
  });
});
