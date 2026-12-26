import { frogbotError } from 'frogbot';
import type { VMAdapter, VMDriver, VMMachine } from 'frogbot/vm';
import { fakeVMAdapter } from 'frogbot/vm/testing';

export const usersSlug = 'users';

/** What the `picker` agent's environment function returns. */
export const picked: { value: unknown } = { value: 'python' };

/**
 * Set to make the next machines fail to be made, to boot or to be destroyed, to take the whole server offline, or to
 * keep it from ever answering a command.
 */
export const broken = {
  create: false,
  start: false,
  destroy: false,
  offline: false,
  silent: false,
};

export const environments: Record<string, VMMachine> = {
  'node-web': { image: 'node:22', network: ['registry.npmjs.org'] },
  python: { image: 'python:3.14' },
};

/** What the check for unsaved work prints in every VM. */
export const workspace = { stdout: '0 0\n' };

const fake = fakeVMAdapter({
  handler: ({ argv }) => {
    if (argv[0] === 'bash') return { stdout: `${argv[2]}\n` };

    return argv[0] === 'sh' ? { ...workspace } : undefined;
  },
});

function answer(): void {
  if (broken.offline) throw frogbotError('vm.unreachable');
}

export const vm: VMAdapter = {
  ...fake,
  machineFor({ environment }: { environment: string }) {
    return environments[environment] ?? {};
  },
  async lookup(args) {
    answer();

    return fake.lookup!(args);
  },
  async inspect(args) {
    answer();

    return fake.inspect(args);
  },
  async connect(args): Promise<VMDriver> {
    const driver = await fake.connect(args);

    return {
      ...driver,
      exec: {
        ...driver.exec,
        async start(command) {
          answer();

          if (broken.silent) await new Promise(() => undefined);

          return driver.exec.start(command);
        },
      },
    };
  },
  async create(args) {
    answer();

    if (broken.create) throw frogbotError('vm.unsupported', 'The image is gone.');

    return fake.create(args);
  },
  async destroy(args) {
    if (args.binding) answer();

    if (broken.destroy) throw frogbotError('vm.unsupported', 'The host is unreachable.');

    return fake.destroy(args);
  },
  async stop(args) {
    answer();

    return fake.stop(args);
  },
  async start(args) {
    answer();

    if (broken.start) throw frogbotError('vm.failed', 'The host is full.');

    return fake.start(args);
  },
};
