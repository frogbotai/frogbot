import { fileURLToPath } from 'node:url';

import { smolvmAdapter } from '@frogbotai/vm-smolvm';
import type { FrogBot } from 'frogbot';
import type { VMMachine } from 'frogbot/vm';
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

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { startFakeSmolvm } from '../unit/vm-smolvm/fakeSmolvm.js';
import { environments, policy, usersSlug, vm } from './shared.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));

const encoder = new TextEncoder();

async function text(body: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(body).text();
}

describe('frogbot.vm', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBot;

  async function createUser(email: string) {
    const user = await frogbot.create({
      collection: usersSlug,
      data: { email, password: 'frogbot-test-password' },
      overrideAccess: true,
    });

    return { ...user, collection: usersSlug } as unknown as NonNullable<
      Parameters<FrogBot['vm']['get']>[0]['user']
    >;
  }

  async function storedRows(): Promise<string> {
    const { docs } = await frogbot.find({ collection: 'vms' as never, overrideAccess: true });

    return JSON.stringify(docs);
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
    vm.capabilities.network = { methods: true, paths: true, gitPushRefs: true };
    delete policy.read;
    delete policy.write;
    vi.restoreAllMocks();
  });

  it('creates a VM, runs it, and deletes its machine with the record', async () => {
    const machines = vm.simulate.machines();
    const created = await frogbot.vm.create({ contextRefs: [{ collection: 'chats', id: 7 }] });

    expect(created).toMatchObject({
      owner: null,
      contextRefs: [{ collection: 'chats', id: '7' }],
      machine: {},
      state: 'stopped',
    });
    expect(created).not.toHaveProperty('adapter');
    expect(vm.simulate.machines()).toBe(machines + 1);

    const found = await frogbot.vm.find({ contextRef: { collection: 'chats', id: '7' } });

    expect(found.docs.map(({ id }) => id)).toEqual([created.id]);

    const running = await frogbot.vm.start({ id: created.id });

    expect(running.state).toBe('running');

    await frogbot.vm.delete({ id: created.id });

    expect(vm.simulate.machines()).toBe(machines);
    await expect(frogbot.vm.get({ id: created.id })).rejects.toMatchObject({
      code: 'vm.not-found',
    });
  });

  it('adopts the machine when the create answer is lost, leaving one machine and one record', async () => {
    const machines = vm.simulate.machines();

    vm.simulate.dropCreateAnswer();

    const created = await frogbot.vm.create({});

    expect(created.binding).toEqual({ machine: `fake-${created.id}` });
    expect(vm.simulate.machines()).toBe(machines + 1);
    expect((await frogbot.vm.find({})).docs).toHaveLength(1);

    await frogbot.vm.delete({ id: created.id });
  });

  it('sends credentials on every start and resume, and never stores them', async () => {
    const { id, binding } = await frogbot.vm.create({
      machine: { credentials: { GITHUB_TOKEN: { hosts: ['github.com'] } } },
    });

    const credentials = { GITHUB_TOKEN: 'secret-value-1' };

    await frogbot.vm.start({ id, credentials });

    expect(vm.simulate.credentials(binding!)).toEqual(credentials);

    vm.simulate.restartHost();

    expect((await frogbot.vm.inspect({ id })).state).toBe('stopped');
    expect(vm.simulate.credentials(binding!)).toBeNull();

    await frogbot.vm.start({ id, credentials: { GITHUB_TOKEN: 'secret-value-2' } });
    await frogbot.vm.pause({ id });
    await frogbot.vm.resume({ id, credentials: { GITHUB_TOKEN: 'secret-value-3' } });

    expect(vm.simulate.credentials(binding!)).toEqual({ GITHUB_TOKEN: 'secret-value-3' });
    expect(await storedRows()).not.toMatch(/secret-value/);

    await frogbot.vm.delete({ id });
  });

  it('makes each VM with its own machine, and a branch with its source machine', async () => {
    const machine: VMMachine = {
      image: 'node:22',
      size: { cpus: 8, memoryMb: 16384, diskGb: 80 },
      env: { NODE_ENV: 'development' },
      network: ['registry.npmjs.org'],
      workdir: '/app',
    };

    const big = await frogbot.vm.create({ machine });
    const plain = await frogbot.vm.create({});

    expect(big.machine).toEqual(machine);
    expect(vm.simulate.machine(big.binding!)).toEqual(machine);
    expect(vm.simulate.machine(plain.binding!)).toEqual({ network: 'none' });

    await frogbot.vm.start({ id: big.id, branchable: true });

    const copy = await frogbot.vm.branch({ id: big.id });

    expect(copy.machine).toEqual(machine);

    for (const { id } of [big, plain, copy]) await frogbot.vm.delete({ id });
  });

  it('changes the network on a start, keeping the credential hosts', async () => {
    const { binding, id } = await frogbot.vm.create({
      machine: { network: 'open', credentials: { TOKEN: { hosts: ['github.com'] } } },
    });

    expect(vm.simulate.machine(binding!)?.network).toBe('open');

    const started = await frogbot.vm.start({ id, network: ['registry.npmjs.org'] });

    expect(started.machine.network).toEqual(['registry.npmjs.org']);
    expect(vm.simulate.machine(binding!)?.network).toEqual(['registry.npmjs.org', 'github.com']);

    await expect(frogbot.vm.start({ id, network: 'open' })).rejects.toMatchObject({
      code: 'vm.running',
    });
    expect((await frogbot.vm.get({ id })).machine.network).toEqual(['registry.npmjs.org']);

    await frogbot.vm.stop({ id });

    expect((await frogbot.vm.start({ id })).machine.network).toEqual(['registry.npmjs.org']);

    await frogbot.vm.delete({ id });
  });

  it('passes the last successful network and credential hosts on every start', async () => {
    const { id } = await frogbot.vm.create({
      machine: { credentials: { TOKEN: { hosts: ['git.example.com'] } } },
    });

    const start = vi.spyOn(vm, 'start');

    await frogbot.vm.start({ id, network: ['registry.example.com'] });

    expect(start.mock.calls[0][0]).toMatchObject({
      machine: { network: ['git.example.com'] },
      network: ['registry.example.com', 'git.example.com'],
    });

    await expect(frogbot.vm.start({ id, network: 'open' })).rejects.toMatchObject({
      code: 'vm.running',
    });

    await frogbot.vm.start({ id });

    expect(start.mock.calls[2][0]).toMatchObject({
      machine: { network: ['registry.example.com', 'git.example.com'] },
    });
    expect(start.mock.calls[2][0]).not.toHaveProperty('network');

    await frogbot.vm.delete({ id });
  });

  it('a concurrent start uses the policy committed by the preceding start', async () => {
    const { id } = await frogbot.vm.create({});
    const entered = Promise.withResolvers<void>();
    const run = vm.start.bind(vm);
    const start = vi.spyOn(vm, 'start').mockImplementationOnce((args) => {
      entered.resolve();

      return run(args);
    });

    const change = frogbot.vm.start({ id, network: ['registry.example.com'] });

    await entered.promise;
    await Promise.all([change, frogbot.vm.start({ id })]);

    expect(start.mock.calls[1][0].machine?.network).toEqual(['registry.example.com']);

    await frogbot.vm.delete({ id });
  });

  it('refuses a stranger at once while another start is running', async () => {
    const { id } = await frogbot.vm.create({});
    const user = await createUser('stranger@example.com');
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const run = vm.start.bind(vm);

    onTestFinished(() => release.resolve());

    vi.spyOn(vm, 'start').mockImplementationOnce(async (args) => {
      entered.resolve();
      await release.promise;

      return run(args);
    });

    const running = frogbot.vm.start({ id });

    await entered.promise;

    await expect(frogbot.vm.start({ id, user, overrideAccess: false })).rejects.toMatchObject({
      status: 403,
    });

    release.resolve();
    await running;
    await frogbot.vm.delete({ id });
  }, 5_000);

  it('a start gives up on one that never ends with vm.busy', async () => {
    const { id } = await frogbot.vm.create({});
    const lock = frogbot.kv.lock.bind(frogbot.kv);

    vi.spyOn(frogbot.kv, 'lock').mockImplementationOnce((key, ttl, fn, options) => {
      expect(options?.wait).toBeLessThan(Infinity);

      return lock(key, ttl, () => lock(key, ttl, fn, { wait: 0 }));
    });

    await expect(frogbot.vm.start({ id })).rejects.toMatchObject({ code: 'vm.busy' });

    await frogbot.vm.delete({ id });
  });

  it('a stop that races a delete says the VM was not found', async () => {
    const { id } = await frogbot.vm.create({});
    const inspect = vm.inspect.bind(vm);

    vi.spyOn(vm, 'inspect').mockImplementationOnce(async (args) => {
      const answer = await inspect(args);

      await frogbot.vm.delete({ id });

      return answer;
    });

    await expect(frogbot.vm.stop({ id })).rejects.toMatchObject({ code: 'vm.not-found' });
  });

  it('makes a VM from an environment, checked and stored like an inline machine', async () => {
    const machineFor = vi.spyOn(vm, 'machineFor');
    const ada = await createUser('ada-env@example.com');
    const made = await frogbot.vm.create({
      user: ada,
      overrideAccess: false,
      environment: 'node-web',
    });

    expect(machineFor).toHaveBeenCalledWith(
      expect.objectContaining({
        environment: 'node-web',
        req: expect.objectContaining({ user: expect.objectContaining({ id: ada.id }) }),
      }),
    );
    expect(made).toMatchObject({ environment: 'node-web', machine: environments['node-web'] });
    expect(vm.simulate.machine(made.binding!)).toMatchObject({
      image: 'node:22',
      workdir: '/app',
      network: ['registry.npmjs.org', 'github.com'],
    });

    await frogbot.vm.delete({ id: made.id });
  });

  it('refuses a named environment without a resolver before creating a default VM', async () => {
    const original = frogbot.config.vm!;
    const machines = vm.simulate.machines();

    onTestFinished(() => {
      frogbot.config.vm = original;
    });

    frogbot.config.vm = { ...original };
    delete frogbot.config.vm.machineFor;

    await expect(frogbot.vm.create({ environment: 'node-web' })).rejects.toMatchObject({
      code: 'vm.invalid',
      message: expect.stringContaining('machineFor'),
    });
    expect(vm.simulate.machines()).toBe(machines);
    expect(await storedRows()).toBe('[]');
  });

  it('refuses a resolver that returns no machine for a named environment', async () => {
    const machines = vm.simulate.machines();

    vi.spyOn(vm, 'machineFor').mockReturnValueOnce(undefined as never);

    await expect(frogbot.vm.create({ environment: 'node-web' })).rejects.toMatchObject({
      code: 'vm.invalid',
      message: expect.stringContaining('node-web'),
    });
    expect(vm.simulate.machines()).toBe(machines);
    expect(await storedRows()).toBe('[]');
  });

  it('refuses an unknown environment, or one with a machine too, before any machine exists', async () => {
    const machines = vm.simulate.machines();

    await expect(frogbot.vm.create({ environment: 'nope' })).rejects.toMatchObject({
      code: 'vm.invalid',
      message: expect.stringContaining("'nope'"),
    });
    await expect(
      frogbot.vm.create({ environment: 'node-web', machine: { image: 'node:22' } }),
    ).rejects.toMatchObject({ code: 'vm.invalid' });
    expect(vm.simulate.machines()).toBe(machines);
    expect(await storedRows()).toBe('[]');
  });

  it('refuses rule limits the adapter cannot enforce, on create and on start, before the adapter runs', async () => {
    const create = vi.spyOn(vm, 'create');
    const start = vi.spyOn(vm, 'start');

    vm.capabilities.network = { methods: false, paths: false, gitPushRefs: false };

    await expect(
      frogbot.vm.create({ machine: { network: [{ host: 'api.github.com', methods: 'get' }] } }),
    ).rejects.toMatchObject({ code: 'vm.unsupported' });
    expect(create).not.toHaveBeenCalled();
    expect(await storedRows()).toBe('[]');

    const { id } = await frogbot.vm.create({ machine: { network: ['github.com'] } });

    await expect(
      frogbot.vm.start({
        id,
        network: [{ host: 'github.com', git: { pushRefs: ['refs/heads/a'] } }],
      }),
    ).rejects.toMatchObject({ code: 'vm.unsupported' });
    expect(start).not.toHaveBeenCalled();

    await frogbot.vm.delete({ id });
  });

  it('refuses a credential port the adapter cannot send to before any row exists', async () => {
    const smolvm = await startFakeSmolvm();

    onTestFinished(() => smolvm.close());

    const real = smolvmAdapter({ url: smolvm.url });

    vm.capabilities.network = real.capabilities.network;

    const create = vi.spyOn(vm, 'create').mockImplementation((args) => real.create(args));

    await expect(
      frogbot.vm.create({
        machine: { credentials: { TOKEN: { hosts: ['git.example.com:8443'] } } },
      }),
    ).rejects.toMatchObject({ code: 'vm.unsupported' });
    expect(create).not.toHaveBeenCalled();
    expect(await storedRows()).toBe('[]');
  });

  it('refuses a credential the machine does not declare, by name and never by value', async () => {
    const { id } = await frogbot.vm.create({});
    const error = await frogbot.vm
      .start({ id, credentials: { NPM_TOKEN: 'secret-value' } })
      .catch((caught: unknown) => caught as Error);

    expect(error).toMatchObject({ code: 'vm.credential-undeclared' });
    expect(String((error as Error).message)).not.toMatch(/secret-value/);

    await frogbot.vm.delete({ id });
  });

  it('runs commands and reaches files through one cached driver', async () => {
    const connect = vi.spyOn(vm, 'connect');
    const { id } = await frogbot.vm.create({});

    await frogbot.vm.start({ id });

    const events = [];

    for await (const event of frogbot.vm.exec.run({ id, command: 'echo hi' })) events.push(event);

    expect(events).toEqual([
      { type: 'output', stream: 'stdout', data: encoder.encode('hi\n') },
      { type: 'exit', code: 0 },
    ]);

    const { hash } = await frogbot.vm.files.write({ id, path: 'a.txt', body: encoder.encode('a') });

    await expect(
      frogbot.vm.files.write({ id, path: 'a.txt', body: encoder.encode('b'), ifHash: 'stale' }),
    ).rejects.toMatchObject({ code: 'vm.conflict' });

    await frogbot.vm.files.write({ id, path: 'a.txt', body: encoder.encode('b'), ifHash: hash });

    expect(await text((await frogbot.vm.files.read({ id, path: 'a.txt' })).body)).toBe('b');
    expect(connect).toHaveBeenCalledTimes(1);

    await frogbot.vm.delete({ id });
  });

  it('kills a command when its signal aborts', async () => {
    const { id } = await frogbot.vm.create({});
    const controller = new AbortController();

    await frogbot.vm.start({ id });

    const run = frogbot.vm.exec.run({
      id,
      execId: 'slow',
      command: 'sleep 30',
      signal: controller.signal,
    });

    setTimeout(() => controller.abort(), 50);

    await expect(
      (async () => {
        for await (const _ of run) void _;
      })(),
    ).rejects.toThrow();

    const sessions = await frogbot.vm.exec.list({ id });

    expect(sessions.find(({ execId }) => execId === 'slow')?.running).toBe(false);

    await frogbot.vm.delete({ id });
  });

  it('refuses a capability the adapter lacks before it runs', async () => {
    const { id } = await frogbot.vm.create({});
    const connect = vi.spyOn(vm, 'connect');
    const watch = frogbot.vm.files.watch({ id, path: '.', signal: new AbortController().signal });

    await expect(watch[Symbol.asyncIterator]().next()).rejects.toMatchObject({
      code: 'vm.unsupported',
    });
    expect(connect).not.toHaveBeenCalled();

    await frogbot.vm.delete({ id });
  });

  it('branches a VM as a new one owned by the caller', async () => {
    const ada = await createUser('ada@example.com');
    const ben = await createUser('ben@example.com');
    const source = await frogbot.vm.create({ user: ada, overrideAccess: false });

    await frogbot.vm.start({ id: source.id, branchable: true });
    await frogbot.vm.files.write({ id: source.id, path: 'kept.txt', body: encoder.encode('kept') });

    policy.write = () => true;

    const copy = await frogbot.vm.branch({ id: source.id, user: ben, overrideAccess: false });

    expect(copy.owner).toEqual({ collection: usersSlug, id: String(ben.id) });

    await frogbot.vm.start({ id: copy.id });

    const read = await frogbot.vm.files.read({ id: copy.id, path: 'kept.txt' });

    expect(await text(read.body)).toBe('kept');

    await frogbot.vm.delete({ id: copy.id });
    await frogbot.vm.delete({ id: source.id });
  });

  it('delete after a lost create answer and a failed lookup leaves no machine behind', async () => {
    const before = vm.simulate.machines();

    vm.simulate.dropCreateAnswer();
    vi.spyOn(vm, 'lookup').mockRejectedValueOnce(new Error('network blip'));

    const failed = await frogbot.vm.create({}).catch((error: unknown) => error);

    expect(failed).toBeInstanceOf(Error);

    const [record] = (await frogbot.vm.find({})).docs;

    expect(record).toMatchObject({ state: 'failed', binding: null });
    expect(vm.simulate.machines()).toBe(before + 1);

    await frogbot.vm.delete({ id: record?.id ?? '' });

    expect((await frogbot.vm.find({})).docs).toHaveLength(0);
    expect(vm.simulate.machines()).toBe(before);
  });

  it('a read-only non-owner cannot run, branch, reach an endpoint or kill', async () => {
    const ada = await createUser('ada2@example.com');
    const ben = await createUser('ben2@example.com');
    const owned = await frogbot.vm.create({ user: ada, overrideAccess: false });

    await frogbot.vm.start({ id: owned.id, user: ada, overrideAccess: false, branchable: true });
    policy.read = () => true;

    const asBen = { id: owned.id, user: ben, overrideAccess: false };
    const run = async () => {
      for await (const _ of frogbot.vm.exec.run({ ...asBen, command: 'echo hi' })) void _;
    };

    await expect(run()).rejects.toMatchObject({ status: 403 });
    await expect(frogbot.vm.branch(asBen)).rejects.toMatchObject({ status: 403 });
    await expect(
      frogbot.vm.endpoint({ ...asBen, port: 3000, protocol: 'http' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(frogbot.vm.exec.kill({ ...asBen, execId: 'x' })).rejects.toMatchObject({
      status: 403,
    });
    await expect(frogbot.vm.stop(asBen)).rejects.toMatchObject({ status: 403 });

    policy.write = () => true;
    const copy = await frogbot.vm.branch(asBen);

    expect(copy.owner).toEqual({ collection: usersSlug, id: String(ben.id) });
  });

  describe('access', () => {
    it("refuses everyone but the owner before the adapter runs, until the app's access allows", async () => {
      const ada = await createUser('ada@example.com');
      const ben = await createUser('ben@example.com');
      const owned = await frogbot.vm.create({ user: ada, overrideAccess: false });

      expect(owned.owner).toEqual({ collection: usersSlug, id: String(ada.id) });

      await frogbot.vm.start({ id: owned.id, user: ada, overrideAccess: false });

      const connect = vi.spyOn(vm, 'connect');
      const inspect = vi.spyOn(vm, 'inspect');
      const asBen = { id: owned.id, user: ben, overrideAccess: false };

      await expect(frogbot.vm.get(asBen)).rejects.toMatchObject({ status: 403 });
      await expect(frogbot.vm.inspect(asBen)).rejects.toMatchObject({ status: 403 });
      await expect(frogbot.vm.files.stat({ ...asBen, path: '.' })).rejects.toMatchObject({
        status: 403,
      });
      expect(connect).not.toHaveBeenCalled();
      expect(inspect).not.toHaveBeenCalled();
      expect((await frogbot.vm.find({ user: ben, overrideAccess: false })).docs).toEqual([]);

      await expect(frogbot.vm.get({ id: owned.id, overrideAccess: false })).rejects.toMatchObject({
        status: 403,
      });
      await expect(frogbot.vm.create({ overrideAccess: false })).rejects.toMatchObject({
        status: 403,
      });

      policy.read = ({ req }) => req.user?.id === ben.id;

      expect((await frogbot.vm.get(asBen)).id).toBe(owned.id);
      expect(await frogbot.vm.files.stat({ ...asBen, path: '.' })).toMatchObject({
        type: 'directory',
      });
      expect((await frogbot.vm.find({ user: ben, overrideAccess: false })).docs).toHaveLength(1);
      await expect(
        frogbot.vm.exec.start({ ...asBen, execId: 'x', command: 'echo no' }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        frogbot.vm.files.write({ ...asBen, path: 'x.txt', body: encoder.encode('x') }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(frogbot.vm.delete(asBen)).rejects.toMatchObject({ status: 403 });

      await frogbot.vm.delete({ id: owned.id, user: ada, overrideAccess: false });
    });
  });
});
