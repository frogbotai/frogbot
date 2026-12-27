import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { drivePlugin } from '@frogbotai/plugin-drive';
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../../../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../../../__helpers/shared/db/dbAdapters.js';
import { staticDir } from '../../shared.js';

const Users: CollectionConfig = {
  slug: 'users',
  admin: { useAsTitle: 'email' },
  auth: true,
  access: openAccess,
  fields: [],
};

const Members: CollectionConfig = {
  slug: 'members',
  auth: true,
  access: openAccess,
  fields: [],
};

const Files: CollectionConfig = {
  slug: 'files',
  file: true,
  authorship: false,
  upload: { staticDir },
  fields: [{ name: 'createdBy', type: 'relationship', relationTo: 'members' }],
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
  collections: [Users, Members, Files],
  plugins: [drivePlugin()],
});
