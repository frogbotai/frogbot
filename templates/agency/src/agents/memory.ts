import { getRoles } from '@frogbotai/plugin-roles';
import type { MemoryAccess } from 'frogbot/memory';

/**
 * Who reaches shared memories. Everyone signed in reads them, and the assistant's own scope stays
 * open. Only admins and managers save or change studio-wide (`team`) facts. `me` is always each
 * person's own.
 */
export const memoryAccess: MemoryAccess = {
  read: ({ req, scope }) => scope === 'agent' || Boolean(req.user),
  write: async ({ req, scope }) =>
    scope !== 'team' ||
    (await getRoles(req)).some(
      (role) => role === 'admin' || role === 'manager',
    ),
};
