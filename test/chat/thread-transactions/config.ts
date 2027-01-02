import { sqliteAdapter } from '@frogbotai/db-sqlite';
import type { CollectionConfig } from 'frogbot';
import { todoTools } from 'frogbot/tools';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../../__helpers/shared/db/dbAdapters.js';
import { agentSlug, chatsSlug, modelPort, usersSlug } from '../shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [],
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
  collections: [Users, { slug: chatsSlug, chat: true, fields: [] }],
  ai: {
    defaultModel: 'test/small-window',
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${modelPort}/v1`,
        apiKey: 'test-key',
        models: [{ id: 'small-window', mode: 'chat', limit: { context: 100_000 } }],
      },
    },
  },
  agents: [
    {
      slug: agentSlug,
      model: 'test/small-window',
      instructions: 'Help the user.',
      access: () => true,
      tools: [...todoTools],
    },
  ],
});
