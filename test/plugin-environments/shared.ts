import { env, type Environment } from '@frogbotai/plugin-environments';
import { definePiece } from 'frogbot/pieces';
import type { VMAdapter, VMNetwork } from 'frogbot/vm';
import { fakeVMAdapter } from 'frogbot/vm/testing';
import { z } from 'zod';

export const usersSlug = 'users';

/** A piece whose linked account is one `accessToken`. */
export const forge = definePiece({
  slug: 'forge',
  label: 'Forge',
  auth: z.object({ accessToken: z.string().min(1) }),
  client: ({ auth }: { auth: unknown }) => auth,
  actions: [],
})();

/** What each command in the fake VMs ran with, in order. */
export const ran: { command: string; env: Record<string, string> }[] = [];

/** The network each boot of the inner adapter was asked for. */
export const boots: (VMNetwork | undefined)[] = [];

export const fake = fakeVMAdapter({
  handler({ command, env: commandEnv }) {
    const text = Array.isArray(command) ? command.join(' ') : command;

    ran.push({ command: text, env: commandEnv });

    if (text.startsWith('git config ')) return {};

    if (text.includes('git') && text.includes(' clone ')) return { stdout: 'Cloning…\n' };

    if (text === 'pnpm install') return { stdout: 'installed\n' };

    if (text === 'pnpm dev') return { stdout: 'listening\n' };

    if (text === 'leaky-setup') {
      return { stderr: `auth failed for ${commandEnv.GITHUB_TOKEN}\n`, code: 1 };
    }

    return undefined;
  },
});

/** The fake adapter, recording the network of every boot. */
export const vm: VMAdapter = {
  ...fake,
  start(args) {
    boots.push(args.network);

    return fake.start(args);
  },
};

export const environments: Environment[] = [
  { name: 'start-only', network: { agent: ['example.com'] }, scripts: { start: 'pnpm dev' } },
  {
    name: 'node-web',
    image: 'node:22',
    size: { cpus: 2, memoryMb: 4096, diskGb: 20 },
    env: { NODE_ENV: 'development' },
    workdir: '/app',
    credentials: {
      GITHUB_TOKEN: { from: forge, hosts: ['github.com', 'api.github.com'] },
      NPM_TOKEN: { from: env('TEST_NPM_TOKEN'), hosts: ['registry.npmjs.org'] },
    },
    scripts: { setup: 'pnpm install', start: 'pnpm dev' },
    repo: { url: 'https://github.com/acme/app.git', branch: 'main' },
  },
  {
    name: 'bot',
    credentials: { GITHUB_TOKEN: { from: { piece: forge, as: 'bot' }, hosts: ['github.com'] } },
    network: { agent: 'none' },
  },
  {
    name: 'leaky',
    credentials: { GITHUB_TOKEN: { from: forge, hosts: ['github.com'], inVm: true } },
    scripts: { setup: 'leaky-setup' },
  },
  {
    name: 'limited-setup',
    network: { setup: [{ host: 'registry.npmjs.org', methods: 'get' }] },
    scripts: { setup: 'pnpm install' },
  },
];
