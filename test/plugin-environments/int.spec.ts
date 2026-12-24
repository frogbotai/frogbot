import { fileURLToPath } from 'node:url';

import { trustedHosts } from '@frogbotai/plugin-environments';
import type { FrogBotInstance } from 'frogbot';
import { fakeVMPlaceholder } from 'frogbot/vm/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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

type User = NonNullable<Parameters<FrogBotInstance['vm']['get']>[0]['user']>;

describe('environmentsPlugin', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;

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
        credential: { token },
      });
    }

    return { ...user, collection: usersSlug };
  }

  async function everythingStored(): Promise<string> {
    const { docs } = await frogbot.find({ collection: 'vms' as never, overrideAccess: true });

    return JSON.stringify(docs);
  }

  const commands = (needle: string) => ran.filter(({ command }) => command.includes(needle));

  async function fileText(id: string, path: string): Promise<string> {
    const { body } = await frogbot.vm.files.read({ id, path });

    return new Response(body).text();
  }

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

    expect(clone?.command).toContain(
      '-c "http.https://github.com/.extraHeader=Authorization: Basic $FROGBOT_GIT_BASIC"',
    );
    expect(clone?.env.FROGBOT_GIT_BASIC).toBe(fakeVMPlaceholder('FROGBOT_GIT_BASIC'));
    expect(clone?.env.GITHUB_TOKEN).toBe(fakeVMPlaceholder('GITHUB_TOKEN'));
    expect(ran.map(({ command }) => command).slice(1)).toEqual(['pnpm install', 'pnpm dev']);

    const spec = fake.simulate.machine(created.binding!)!;

    expect(spec.network).toEqual(expect.arrayContaining([...trustedHosts]));
    expect(spec.network).not.toBe('open');
    expect(fake.simulate.credentials(created.binding!)).toEqual({
      GITHUB_TOKEN: GITHUB,
      NPM_TOKEN: NPM,
      FROGBOT_GIT_BASIC: BASIC,
    });
    expect(await fileText(created.id, '/.frogbot/environment-ready')).toBe('ready\n');

    await frogbot.vm.start({ id: created.id, user });

    expect(commands('pnpm install')).toHaveLength(1);
    expect(commands('pnpm dev')).toHaveLength(1);

    await frogbot.vm.stop({ id: created.id, user });
    await frogbot.vm.start({ id: created.id, user });

    expect(commands('pnpm install')).toHaveLength(1);
    expect(commands(' clone ')).toHaveLength(1);
    expect(commands('pnpm dev')).toHaveLength(2);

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
    ).upsert({ app: 'bot', piece: 'forge', method: 'secret', credential: { token: BOT } });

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

    expect(failure).toMatchObject({ code: 'vm.failed' });
    expect((failure as Error).message).toContain('auth failed for ***');
    expect((failure as Error).message).not.toContain(GITHUB);
    expect(ran[0]?.env.GITHUB_TOKEN).toBe(GITHUB);

    const saved = await frogbot.vm.get({ id: created.id, user });

    expect(saved.state).toBe('failed');
    expect(saved.stateReason).toContain('auth failed for ***');
    expect(await everythingStored()).not.toContain(GITHUB);

    await expect(frogbot.vm.start({ id: created.id, user })).rejects.toMatchObject({
      code: 'vm.failed',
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
});
