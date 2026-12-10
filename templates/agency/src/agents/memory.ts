import { getRoles } from '@frogbotai/plugin-roles';
import type { MemoryAccess } from 'frogbot/memory';

/**
 * Who reaches shared memories. Everyone signed in reads them. Only admins and managers save or
 * change the studio's (`team`) and the assistant's own (`agent`) facts, because pinned ones reach
 * every chat. `me` is always each person's own.
 */
export const memoryAccess: MemoryAccess = {
  read: ({ req }) => Boolean(req.user),
  write: async ({ req, scope }) =>
    scope === 'me' ||
    (await getRoles(req)).some(
      (role) => role === 'admin' || role === 'manager',
    ),
};
