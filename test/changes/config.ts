import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import { type CollectionConfig, enableSignIn } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import {
  hookLoginEmail,
  ownedSlug,
  secretsSlug,
  sessionsOnlySlug,
  tasksSlug,
  usersSlug,
} from './shared.js';

const Users: CollectionConfig = enableSignIn({
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
  hooks: {
    afterLogin: [
      async ({ req, user }) => {
        if (user.email !== hookLoginEmail) return;

        await req.payload.create({ collection: tasksSlug, data: { title: 'From login' }, req });
      },
    ],
  },
});

const Tasks: CollectionConfig = {
  slug: tasksSlug,
  access: openAccess,
  fields: [
    { name: 'title', type: 'text' },
    { name: 'stage', type: 'text' },
  ],
};

const Secrets: CollectionConfig = {
  slug: secretsSlug,
  access: { ...openAccess, read: () => false },
  fields: [{ name: 'title', type: 'text' }],
};

const SessionsOnly: CollectionConfig = {
  slug: sessionsOnlySlug,
  access: { ...openAccess, read: ({ req }) => Boolean(req.user) && !req.user?.apiKey },
  fields: [{ name: 'title', type: 'text' }],
};

const Owned: CollectionConfig = {
  slug: ownedSlug,
  access: {
    ...openAccess,
    read: ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false),
  },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'owner', type: 'relationship', relationTo: usersSlug },
  ],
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
  collections: [Users, Tasks, Secrets, SessionsOnly, Owned],
  plugins: [apiKeysPlugin()],
});
