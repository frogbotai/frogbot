import { sqliteAdapter } from '@frogbotai/db-sqlite';
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';
import { ownedSlug, secretsSlug, tasksSlug, usersSlug } from './shared.js';

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'name', type: 'text' }],
};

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
  collections: [Users, Tasks, Secrets, Owned],
});
