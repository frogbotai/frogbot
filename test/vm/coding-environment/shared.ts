import { frogbotError } from 'frogbot';
import type { VMMachine } from 'frogbot/vm';
import { fakeVMAdapter } from 'frogbot/vm/testing';

export const usersSlug = 'users';

/** What the `picker` agent's environment function returns. */
export const picked: { value: unknown } = { value: 'python' };

/** Set to make the next machines fail to be made, to boot or to be destroyed. */
export const broken = { create: false, start: false, destroy: false };

export const environments: Record<string, VMMachine> = {
  'node-web': { image: 'node:22', network: ['registry.npmjs.org'] },
  python: { image: 'python:3.14' },
};

const fake = fakeVMAdapter({
  handler: ({ argv }) => (argv[0] === 'bash' ? { stdout: `${argv[2]}\n` } : undefined),
});

export const vm = {
  ...fake,
  machineFor({ environment }: { environment: string }) {
    return environments[environment] ?? {};
  },
  lookup: undefined,
  async create(args: Parameters<typeof fake.create>[0]) {
    if (broken.create) throw frogbotError('vm.unsupported', 'The image is gone.');

    return fake.create(args);
  },
  async destroy(args: Parameters<typeof fake.destroy>[0]) {
    if (broken.destroy) throw frogbotError('vm.unsupported', 'The host is unreachable.');

    return fake.destroy(args);
  },
  async start(args: Parameters<typeof fake.start>[0]) {
    if (broken.start) throw frogbotError('vm.failed', 'The host is full.');

    return fake.start(args);
  },
};
