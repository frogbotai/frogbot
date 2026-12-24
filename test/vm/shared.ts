import { frogbotError } from 'frogbot';
import type { VMAccessArgs, VMMachine } from 'frogbot/vm';
import { fakeVMAdapter } from 'frogbot/vm/testing';

export const usersSlug = 'users';

/** What the app's access functions answer; each test sets its own. */
export const policy: {
  read?: (args: VMAccessArgs) => boolean;
  write?: (args: VMAccessArgs) => boolean;
} = {};

/** The machine of each environment `machineFor` knows, as a wrapping plugin would define them. */
export const environments: Record<string, VMMachine> = {
  'node-web': {
    image: 'node:22',
    env: { NODE_ENV: 'development' },
    network: ['registry.npmjs.org'],
    workdir: '/app',
    credentials: { GITHUB_TOKEN: { hosts: ['github.com'] } },
  },
  private: {},
};

export const vm = Object.assign(
  fakeVMAdapter({
    capabilities: { watch: false },
    access: {
      read: (args) => policy.read?.(args) ?? false,
      write: (args) => policy.write?.(args) ?? false,
    },
  }),
  {
    machineFor({ environment }: { environment: string }) {
      const machine = environments[environment];

      if (!machine) throw frogbotError('vm.invalid', `There is no environment '${environment}'.`);

      return machine;
    },
  },
);
