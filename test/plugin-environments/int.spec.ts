import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';

import { trustedHosts } from '@frogbotai/plugin-environments';
import { type FrogBot, frogbotError } from 'frogbot';
import { fakeVMPlaceholder } from 'frogbot/vm/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { environmentsAdapter } from '../../packages/plugins/plugin-environments/src/adapter.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { boots, environments, fake, ran, usersSlug, vm } from './shared.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));

const GITHUB = 'ghp_linked-secret-token';
const NPM = 'npm_server-secret-token';
const BOT = 'ghp_bot-secret-token';
const BASIC = Buffer.from(`x-access-token:${GITHUB}`).toString('base64');

type User = NonNullable<Parameters<FrogBot['vm']['get']>[0]['user']>;

describe('environmentsPlugin', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBot;

  async function createUser(email: string, token?: string): Promise<User> {
    const user = await frogbot.create({
      collection: usersSlug,
      data: { email, password: 'frogbot-test-password' },
      overrideAccess: true,
    });

    if (token) {
      await (
        await frogbot.connections.store
      ).upsert({
        owner: { id: user.id, collection: usersSlug },
        piece: 'forge',
        method: 'secret',
        credential: { accessToken: token },
      });
    }

    return { ...user, collection: usersSlug };
  }

  async function everythingStored(): Promise<string> {
    const { docs } = await frogbot.find({ collection: 'vms' as never, overrideAccess: true });

    return JSON.stringify(docs);
  }

  const commands = (needle: string) => ran.filter(({ command }) => command.includes(needle));

  beforeAll(async () => {
    process.env.TEST_NPM_TOKEN = NPM;
    booted = await bootFrogBot(dirname);
    frogbot = booted.frogbot;
  });

  afterAll(async () => {
    delete process.env.TEST_NPM_TOKEN;
    await booted?.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(frogbot, 'empty');
    ran.length = 0;
    boots.length = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fake.capabilities.credentials = 'host';
    fake.capabilities.network = { methods: true, paths: true, gitPushRefs: true };
  });

  it('creates the mapped machine, under the setup network until setup has run', async () => {
    const user = await createUser('maker@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    expect(created.environment).toBe('node-web');
    expect(created.machine).toEqual({
      image: 'node:22',
      size: { cpus: 2, memoryMb: 4096, diskGb: 20 },
      env: { NODE_ENV: 'development' },
      workdir: '/app',
      network: [...trustedHosts],
      credentials: {
        GITHUB_TOKEN: { hosts: ['github.com', 'api.github.com'] },
        NPM_TOKEN: { hosts: ['registry.npmjs.org'] },
        FROGBOT_GIT_BASIC: { hosts: ['github.com'] },
      },
    });
    expect(fake.simulate.machine(created.binding!)?.network).toBe('open');

    const machines = fake.simulate.machines();

    await expect(frogbot.vm.create({ environment: 'nope', user })).rejects.toMatchObject({
      code: 'vm.invalid',
      message: expect.stringContaining("There is no environment 'nope'"),
    });
    expect(fake.simulate.machines()).toBe(machines);
  });

  it('clones, runs setup once, switches to the agent network and runs the start script', async () => {
    const user = await createUser('runner@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });
    const started = await frogbot.vm.start({ id: created.id, user });

    expect(started.state).toBe('running');

    const [clone] = commands(' clone ');
    const gitAuth = `git config --global user.name 'FrogBot' && git config --global user.email 'noreply@frogbot.ai' && git config --global --replace-all 'http.https://github.com/.extraHeader' "Authorization: Basic $FROGBOT_GIT_BASIC"`;

    expect(commands('git config')[0]?.command).toBe(gitAuth);
    expect(clone?.env.FROGBOT_GIT_BASIC).toBe(fakeVMPlaceholder('FROGBOT_GIT_BASIC'));
    expect(clone?.env.GITHUB_TOKEN).toBe(fakeVMPlaceholder('GITHUB_TOKEN'));
    expect(ran.map(({ command }) => command)).toEqual([
      gitAuth,
      clone?.command,
      'pnpm install',
      gitAuth,
      'pnpm dev',
    ]);

    const spec = fake.simulate.machine(created.binding!)!;

    expect(spec.network).toEqual(expect.arrayContaining([...trustedHosts]));
    expect(spec.network).not.toBe('open');
    expect(fake.simulate.credentials(created.binding!)).toEqual({
      GITHUB_TOKEN: GITHUB,
      NPM_TOKEN: NPM,
      FROGBOT_GIT_BASIC: BASIC,
    });

    await frogbot.vm.start({ id: created.id, user });

    expect(commands('pnpm install')).toHaveLength(1);
    expect(commands('pnpm dev')).toHaveLength(1);

    await frogbot.vm.stop({ id: created.id, user });
    await frogbot.vm.start({ id: created.id, user });

    expect(commands('pnpm install')).toHaveLength(1);
    expect(commands(' clone ')).toHaveLength(1);
    expect(commands('pnpm dev')).toHaveLength(2);
    expect(commands('git config')).toHaveLength(3);

    await frogbot.vm.pause({ id: created.id, user });
    fake.simulate.restartHost();
    await frogbot.vm.start({ id: created.id, user });
    await frogbot.vm.pause({ id: created.id, user });
    const before = ran.length;

    await frogbot.vm.resume({ id: created.id, user });

    expect(ran).toHaveLength(before);
    expect(fake.simulate.credentials(created.binding!)).toMatchObject({ GITHUB_TOKEN: GITHUB });

    const stored = await everythingStored();

    for (const secret of [GITHUB, NPM, BASIC]) {
      expect(stored).not.toContain(secret);
      expect(JSON.stringify(ran)).not.toContain(secret);
    }
  });

  it('passes the saved agent policy to both boots, including the more permissive setup boot', async () => {
    const user = await createUser('policy@example.com', GITHUB);
    const { id } = await frogbot.vm.create({ environment: 'node-web', user });
    const start = vi.spyOn(vm, 'start');

    await frogbot.vm.start({ id, user });

    expect(start.mock.calls[0][0].network).toBe('open');
    expect(start.mock.calls[0][0].machine?.network).toEqual(
      expect.arrayContaining([...trustedHosts]),
    );
    expect(start.mock.calls[1][0].machine).toEqual(start.mock.calls[0][0].machine);
    expect(start.mock.calls[1][0].network).toEqual(start.mock.calls[0][0].machine?.network);
  });

  it('refreshes credentials on a running VM without rerunning the scripts', async () => {
    const user = await createUser('rotated@example.com', GITHUB);
    const { id, binding } = await frogbot.vm.create({ environment: 'node-web', user });

    await frogbot.vm.start({ id, user });
    vi.stubEnv('TEST_NPM_TOKEN', 'rotated');
    await frogbot.vm.start({ id, user });

    expect(fake.simulate.credentials(binding!)?.NPM_TOKEN).toBe('rotated');
    expect(commands('pnpm install')).toHaveLength(1);
  });

  it('resumes a paused VM on start, so its running processes survive', async () => {
    const user = await createUser('pauser@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    await frogbot.vm.start({ id: created.id, user });
    await frogbot.vm.pause({ id: created.id, user });

    const before = { boots: boots.length, ran: ran.length };
    const started = await frogbot.vm.start({ id: created.id, user });

    expect(started.state).toBe('running');
    expect({ boots: boots.length, ran: ran.length }).toEqual(before);
    expect(fake.simulate.credentials(created.binding!)).toMatchObject({ GITHUB_TOKEN: GITHUB });
  });

  it('starts a paused VM cold when its memory is lost, with its start script', async () => {
    const user = await createUser('lost-pause@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    await frogbot.vm.start({ id: created.id, user });
    await frogbot.vm.pause({ id: created.id, user });

    vi.spyOn(vm, 'resume').mockImplementationOnce(async (ref) => {
      await vm.stop(ref);

      throw frogbotError('vm.not-running', "The machine's memory was lost while it was paused.");
    });

    expect(await frogbot.vm.start({ id: created.id, user })).toMatchObject({ state: 'running' });
    expect(commands('pnpm install')).toHaveLength(1);
    expect(commands('pnpm dev')).toHaveLength(2);
  });

  it('resumes a paused VM started with a new network, without rerunning its start script', async () => {
    const user = await createUser('waker@example.com');
    const created = await frogbot.vm.create({ environment: 'start-only', user });

    await frogbot.vm.start({ id: created.id, user });
    await frogbot.vm.pause({ id: created.id, user });

    const network = ['example.com', 'api.example.com'];
    const started = await frogbot.vm.start({ id: created.id, user, network });

    expect(started.state).toBe('running');
    expect(started.machine.network).toEqual(network);
    expect(commands('pnpm dev')).toHaveLength(1);
  });

  it('runs setup once when two starts race', async () => {
    const user = await createUser('racer@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    await Promise.all([
      frogbot.vm.start({ id: created.id, user }),
      frogbot.vm.start({ id: created.id, user }),
    ]);

    expect(commands('pnpm install')).toHaveLength(1);
    expect(commands('pnpm dev')).toHaveLength(1);
  });

  it('fails the start with the connections error when the owner linked no account', async () => {
    const user = await createUser('unlinked@example.com');
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    await expect(frogbot.vm.start({ id: created.id, user })).rejects.toMatchObject({
      code: 'connection.not-linked',
    });
    expect(ran).toHaveLength(0);
  });

  it("uses the app's account for `{ piece, as }`", async () => {
    const user = await createUser('botless@example.com');

    await (
      await frogbot.connections.store
    ).upsert({ app: 'bot', piece: 'forge', method: 'secret', credential: { accessToken: BOT } });

    const created = await frogbot.vm.create({ environment: 'bot', user });

    await frogbot.vm.start({ id: created.id, user });

    expect(fake.simulate.credentials(created.binding!)).toEqual({ GITHUB_TOKEN: BOT });
    expect(fake.simulate.machine(created.binding!)?.network).toEqual(['github.com']);
  });

  it('marks the VM failed with the output masked when setup fails, and retries on the next start', async () => {
    fake.capabilities.credentials = 'env';

    const user = await createUser('leaky@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'leaky', user });
    const failure = await frogbot.vm.start({ id: created.id, user }).catch((error: Error) => error);

    expect(failure).toMatchObject({ code: 'vm.start-failed' });
    expect((failure as Error).message).toMatch(
      /^The environment's setup step exited with code \d+:\n[^]*auth failed for \*\*\*/,
    );
    expect(failure).toMatchObject({ data: { vmId: created.id } });
    expect((failure as Error).message).not.toContain(GITHUB);
    expect(ran[0]?.env.GITHUB_TOKEN).toBe(GITHUB);

    const saved = await frogbot.vm.get({ id: created.id, user });

    expect(saved.state).toBe('failed');
    expect(saved.stateReason).toContain('auth failed for ***');
    expect(await everythingStored()).not.toContain(GITHUB);

    await expect(frogbot.vm.start({ id: created.id, user })).rejects.toMatchObject({
      code: 'vm.start-failed',
    });
    expect(commands('leaky-setup')).toHaveLength(2);
  });

  it("refuses a setup network rule the adapter can't enforce, before any machine exists", async () => {
    fake.capabilities.network = { methods: false, paths: true, gitPushRefs: true };

    const machines = fake.simulate.machines();

    await expect(frogbot.vm.create({ environment: 'limited-setup' })).rejects.toMatchObject({
      code: 'vm.unsupported',
    });
    expect(fake.simulate.machines()).toBe(machines);
  });

  it('boots a start-only environment once, on the agent network', async () => {
    const created = await frogbot.vm.create({ environment: 'start-only' });

    await frogbot.vm.start({ id: created.id });

    expect(boots).toEqual([['example.com']]);
    expect(commands('pnpm dev')).toHaveLength(1);
  });

  it('sends only the credentials the VM declared at create, after the config gains one', async () => {
    process.env.TEST_NEW_TOKEN = 'new-secret-value';

    const created = await frogbot.vm.create({ environment: 'start-only' });
    const edited = environments.map((each) =>
      each.name === 'start-only'
        ? {
            ...each,
            credentials: { NEW_TOKEN: { from: { env: 'TEST_NEW_TOKEN' }, hosts: ['example.com'] } },
          }
        : each,
    );

    const restarted = environmentsAdapter({
      adapter: vm,
      environments: new Map(edited.map((each) => [each.name, each])),
    });

    await restarted.init?.({ frogbot });
    await restarted.start({ vmId: created.id, binding: created.binding!, credentials: {} });

    expect(fake.simulate.credentials(created.binding!)).toEqual({});

    delete process.env.TEST_NEW_TOKEN;
  });

  async function restartedAdapter(defined = environments) {
    const restarted = environmentsAdapter({
      adapter: vm,
      environments: new Map(defined.map((each) => [each.name, each])),
    });

    await restarted.init?.({ frogbot });

    return restarted;
  }

  it.each(['hosts', 'inVm', 'repo'])(
    'refuses a changed credential binding before lookup on start or resume (%s)',
    async (change) => {
      const user = await createUser('drift@example.com', GITHUB);
      const { id, binding } = await frogbot.vm.create({ environment: 'node-web', user });
      const original = environments.find(({ name }) => name === 'node-web')!;
      const updated = {
        ...original,
        ...(change === 'repo' ? { repo: { url: 'https://api.github.com/acme/app.git' } } : {}),
        credentials: {
          ...original.credentials,
          GITHUB_TOKEN: {
            ...original.credentials!.GITHUB_TOKEN,
            ...(change === 'hosts' ? { hosts: ['github.com'] } : {}),
            ...(change === 'inVm' ? { inVm: true } : {}),
          },
        },
      };

      const restarted = await restartedAdapter([updated]);
      const resolve = vi.spyOn(frogbot.connections, 'resolve');
      const ref = { vmId: id, binding: binding!, credentials: {} };

      await expect(restarted.start(ref)).rejects.toMatchObject({ code: 'vm.invalid' });
      await expect(restarted.resume!(ref)).rejects.toMatchObject({ code: 'vm.invalid' });
      expect(resolve).not.toHaveBeenCalled();
      expect(fake.simulate.credentials(binding!)).toBeNull();
      expect(boots).toHaveLength(0);
    },
  );

  it('never boots a ready VM back onto the setup network after the server restarts', async () => {
    const user = await createUser('ready@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    await frogbot.vm.start({ id: created.id, user });
    await frogbot.vm.stop({ id: created.id, user });
    boots.length = 0;

    const restarted = await restartedAdapter();

    await restarted.start({ vmId: created.id, binding: created.binding!, credentials: {} });

    expect(boots).toHaveLength(1);
    expect(boots[0]).not.toBe('open');
    expect(commands('pnpm install')).toHaveLength(1);
    expect(commands(' clone ')).toHaveLength(1);
  });

  it('starts a branch of a ready VM on the agent network, without running setup again', async () => {
    const user = await createUser('brancher@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    await frogbot.vm.start({ id: created.id, user, branchable: true });

    const copy = await frogbot.vm.branch({ id: created.id, user });

    boots.length = 0;
    await frogbot.vm.start({ id: copy.id, user });

    expect(boots.filter((network) => network === 'open')).toHaveLength(0);
    expect(commands('pnpm install')).toHaveLength(1);
  });

  it('keeps a failed setup failed after a server restart, and leaves the VM stopped', async () => {
    fake.capabilities.credentials = 'env';

    const user = await createUser('failed@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'leaky', user });

    await expect(frogbot.vm.start({ id: created.id, user })).rejects.toMatchObject({
      code: 'vm.start-failed',
    });

    const restarted = await restartedAdapter();
    const ref = { vmId: created.id, binding: created.binding! };

    expect(await restarted.inspect(ref)).toMatchObject({
      state: 'failed',
      reason: expect.stringContaining('auth failed for ***'),
    });
    expect((await fake.inspect(ref)).state).toBe('stopped');
  });

  it('recovers a VM whose setup failed once the script is fixed and the server restarts', async () => {
    fake.capabilities.credentials = 'env';

    const user = await createUser('fixed@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'leaky', user });

    await expect(frogbot.vm.start({ id: created.id, user })).rejects.toMatchObject({
      code: 'vm.start-failed',
    });

    const restarted = await restartedAdapter(
      environments.map((each) =>
        each.name === 'leaky' ? { ...each, scripts: { setup: 'pnpm install' } } : each,
      ),
    );

    const ref = { vmId: created.id, binding: created.binding! };

    await restarted.start({ ...ref, credentials: {} });

    expect(commands('pnpm install')).toHaveLength(1);
    expect(await restarted.inspect(ref)).toMatchObject({ state: 'running' });
  });

  it('passes on an error worth retrying, keeps the VM, and starts it on the next call', async () => {
    const user = await createUser('busy@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    await frogbot.vm.start({ id: created.id, user });
    await frogbot.vm.stop({ id: created.id, user });

    vi.spyOn(vm, 'start').mockRejectedValueOnce(frogbotError('vm.busy'));

    await expect(frogbot.vm.start({ id: created.id, user })).rejects.toMatchObject({
      code: 'vm.busy',
      retryable: true,
    });
    expect(await frogbot.vm.get({ id: created.id, user })).toMatchObject({
      binding: created.binding,
      state: 'stopped',
      stateReason: null,
    });

    expect(await frogbot.vm.start({ id: created.id, user })).toMatchObject({
      binding: created.binding,
      state: 'running',
    });
    expect(commands('pnpm install')).toHaveLength(1);
  });

  it('hides a credential in the cause of an error it passes on', async () => {
    const user = await createUser('cause@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    vi.spyOn(vm, 'start').mockRejectedValueOnce(
      frogbotError('vm.unreachable', { cause: new Error(`proxy 502: ${GITHUB}`) }),
    );

    const error: unknown = await frogbot.vm
      .start({ id: created.id, user })
      .catch((cause: unknown) => cause);

    expect(error).toMatchObject({ code: 'vm.unreachable', retryable: true });
    expect(inspect(error)).not.toContain(GITHUB);
  });

  it('stops a VM whose start the caller aborted partway', async () => {
    const user = await createUser('aborted@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });
    const ref = { vmId: created.id, binding: created.binding! };
    const controller = new AbortController();
    const restarted = await restartedAdapter();

    vi.spyOn(vm, 'connect').mockImplementationOnce(() => {
      controller.abort();

      return Promise.reject(new Error('The caller aborted.'));
    });

    const stop = vi.spyOn(vm, 'stop');

    await expect(
      restarted.start({ ...ref, credentials: {}, signal: controller.signal }),
    ).rejects.toThrow();
    expect(stop.mock.lastCall?.[0].signal?.aborted).not.toBe(true);
    expect((await fake.inspect(ref)).state).toBe('stopped');
  });

  it('boots a VM again that a lost server left running before it was ready', async () => {
    const user = await createUser('half@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    await frogbot.vm.start({ id: created.id, user });
    await frogbot.vm.stop({ id: created.id, user });

    vi.spyOn(vm, 'connect').mockRejectedValueOnce(frogbotError('vm.unreachable'));
    vi.spyOn(vm, 'stop').mockRejectedValueOnce(frogbotError('vm.unreachable'));

    await expect(frogbot.vm.start({ id: created.id, user })).rejects.toMatchObject({
      code: 'vm.unreachable',
    });
    expect((await fake.inspect({ vmId: created.id, binding: created.binding! })).state).toBe(
      'running',
    );
    expect(await frogbot.vm.get({ id: created.id, user })).toMatchObject({ state: 'failed' });

    boots.length = 0;

    expect(await frogbot.vm.start({ id: created.id, user })).toMatchObject({ state: 'running' });
    expect(boots).toHaveLength(1);
  });

  it('refuses to start or resume a VM whose environment left the config, instead of booting it bare', async () => {
    const user = await createUser('removed@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });
    const ref = { vmId: created.id, binding: created.binding! };

    const restarted = await restartedAdapter(
      environments.filter(({ name }) => name !== 'node-web'),
    );

    const refusal = {
      code: 'vm.invalid',
      message: expect.stringMatching(/Add 'node-web' back(?!.*delete)/),
    };

    await expect(restarted.start({ ...ref, credentials: {} })).rejects.toMatchObject(refusal);
    await expect(restarted.resume!({ ...ref, credentials: {} })).rejects.toMatchObject(refusal);
    expect(boots).toHaveLength(0);

    await restarted.destroy(ref);

    expect(await fake.inspect(ref)).toMatchObject({ state: 'lost' });
  });

  it("does not run setup again over a copy's files when the server stopped before its branch was saved", async () => {
    const user = await createUser('dropped@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'node-web', user });

    await frogbot.vm.start({ id: created.id, user, branchable: true });

    const branch = fake.branch!.bind(fake);

    vi.spyOn(vm, 'branch').mockImplementationOnce(async (args) => {
      await branch(args);

      throw new Error('The server stopped.');
    });

    await expect(frogbot.vm.branch({ id: created.id, user })).rejects.toThrow(
      'The server stopped.',
    );

    const { docs } = await frogbot.vm.find({ user });
    const copy = docs.find(({ branchOf }) => branchOf === created.id)!;

    await frogbot.update({
      collection: 'vms' as never,
      id: copy.id,
      data: { state: 'provisioning', stateReason: null },
      overrideAccess: true,
    });

    await frogbot.vm.start({ id: copy.id, user });

    expect(commands(' clone ')).toHaveLength(1);
    expect(commands('pnpm install')).toHaveLength(1);
  });

  it('runs a failing setup once when two starts race, and fails both with the output masked', async () => {
    fake.capabilities.credentials = 'env';

    const user = await createUser('race-fail@example.com', GITHUB);
    const created = await frogbot.vm.create({ environment: 'leaky', user });

    const results = await Promise.allSettled([
      frogbot.vm.start({ id: created.id, user }),
      frogbot.vm.start({ id: created.id, user }),
    ]);

    expect(commands('leaky-setup')).toHaveLength(1);

    for (const result of results) {
      expect(result.status).toBe('rejected');
      expect(String((result as PromiseRejectedResult).reason?.message)).not.toContain(GITHUB);
    }
  });
});
