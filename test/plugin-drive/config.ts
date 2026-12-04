import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { drivePlugin } from '@frogbotai/plugin-drive';
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import { staticDir } from './shared.js';

const Users: CollectionConfig = {
  slug: 'users',
  admin: { useAsTitle: 'email' },
  auth: true,
  access: openAccess,
  fields: [{ name: 'roles', type: 'select', hasMany: true, options: ['sales', 'support'] }],
};

const Files: CollectionConfig = {
  slug: 'files',
  file: true,
  upload: { staticDir },
  access: {
    read: ({ req }) => Boolean(req.user && req.user.email !== 'blocked@frogbot.local'),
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
  ai: {
    defaultModel: 'test/model',
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:9/v1',
        apiKey: 'test-key',
        models: [{ id: 'model', mode: 'chat' }],
      },
    },
  },
  agents: [{ slug: 'general', model: 'test/model', instructions: 'Help.', access: () => true }],
  collections: [Users, Files],
  plugins: [drivePlugin()],
});
