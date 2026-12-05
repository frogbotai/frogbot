import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { drivePlugin } from '@frogbotai/plugin-drive';
import type { Access, CollectionConfig } from 'frogbot';
import { definePlugin } from 'frogbot';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../../__helpers/shared/db/dbAdapters.js';
import { staticDir } from '../shared.js';

const ownerOnly: Access = ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false);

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
  access: { update: ownerOnly, delete: ownerOnly },
  fields: [],
};

const Folders: CollectionConfig = {
  slug: 'folders',
  folders: true,
  admin: { useAsTitle: 'name' },
  access: { read: () => ({ name: { not_equals: 'Hidden parent' } }) },
  fields: [{ name: 'name', type: 'text', required: true }],
};

const lockedFiles = definePlugin({
  slug: 'test-locked-files',
  order: 400,
  plugin: ({ config }) => ({
    ...config,
    collections: config.collections.map((collection) => {
      if (collection.slug !== 'files') return collection;

      const update = collection.access?.update;

      return {
        ...collection,
        access: {
          ...collection.access,
          update: async (args) => {
            const allowed = update ? await update(args) : Boolean(args.req.user);

            if (allowed === false) return false;

            const locked = { filename: { not_equals: 'locked.txt' } };

            return allowed === true ? locked : { and: [allowed, locked] };
          },
        },
      };
    }),
  }),
});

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
  collections: [Users, Files, Folders],
  plugins: [
    drivePlugin({ canShare: ({ req }) => req.user?.email !== 'sam@frogbot.local' }),
    lockedFiles(),
  ],
});
