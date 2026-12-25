import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { drivePlugin, driveTools } from '@frogbotai/plugin-drive';
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import { staticDir } from './shared.js';

const Users: CollectionConfig = {
  slug: 'users',
  admin: { useAsTitle: 'email' },
  auth: true,
  access: openAccess,
  fields: [],
};

const emailOf = (user: unknown) => String((user as { email?: unknown } | null)?.email ?? '');

const Files: CollectionConfig = {
  slug: 'files',
  file: true,
  upload: { staticDir },
  access: {
    read: ({ req }) => Boolean(req.user && !emailOf(req.user).includes('blocked')),
  },
  fields: [],
  search: { content: { lexical: { fields: ['text'] } } },
};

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
  ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: { apiKey: 'test-key' } } },
  agents: [
    {
      slug: 'general',
      model: 'openai/gpt-5.4-mini',
      instructions: 'Help.',
      tools: [...driveTools],
      access: () => true,
    },
  ],
  collections: [Users, Files],
  plugins: [
    drivePlugin({
      canShare: ({ req }) => !emailOf(req.user).startsWith('noshare'),
      userHasAccessToAll: ({ req }) => Promise.resolve(emailOf(req.user).startsWith('admin')),
    }),
  ],
});
