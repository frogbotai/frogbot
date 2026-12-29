import type { VMAccessArgs } from 'frogbot/vm';
import { fakeVMAdapter } from 'frogbot/vm/testing';

export const usersSlug = 'users';

/** What the app's access functions answer; each test sets its own. */
export const policy: {
  read?: (args: VMAccessArgs) => boolean;
  write?: (args: VMAccessArgs) => boolean;
} = {};

export const vm = fakeVMAdapter({
  capabilities: { watch: false },
  access: {
    read: (args) => policy.read?.(args) ?? false,
    write: (args) => policy.write?.(args) ?? false,
  },
});
