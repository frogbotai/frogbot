import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { drivePlugin } from '@frogbotai/plugin-drive';
import type { RoleSlug } from '@frogbotai/plugin-roles';
import { rolesPlugin } from '@frogbotai/plugin-roles';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../../__helpers/shared/db/dbAdapters.js';
import { staticDir } from '../shared.js';

/** How many times the resolver ran, so a spec can check plugin-roles' per-user cache holds. */
export const resolverCalls = { count: 0 };

export default await buildTestConfig({
  ...(getCurrentDatabaseAdapter() === 'sqlite'
    ? {
        db: sqliteAdapter({
          client: {
            url: process.env.SQLITE_URL || process.env.DATABASE_URL || 'file:./test-payload.db',
          },
          transactionOptions: {},
        }),
      }
    : {}),
  admin: { user: 'users' },
  collections: [
    { slug: 'users', admin: { useAsTitle: 'email' }, auth: true, access: openAccess, fields: [] },
    { slug: 'files', file: true, upload: { staticDir }, fields: [] },
  ],
  plugins: [
    rolesPlugin({
      roles: ['sales', 'support'],
      resolveRoles: async (req) => {
        resolverCalls.count += 1;
        await Promise.resolve();

        return [...((req.user as { roles?: RoleSlug[] } | null)?.roles ?? []), 'ghost'];
      },
    }),
    drivePlugin(),
  ],
});
