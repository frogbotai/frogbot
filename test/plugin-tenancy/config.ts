import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { tenancyPlugin, tenantScoped } from '@frogbotai/plugin-tenancy';

import { buildTestConfig } from '../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../__helpers/shared/db/dbAdapters.js';

const locked = { create: () => false, update: () => false };

export default await buildTestConfig({
  ...(getCurrentDatabaseAdapter() === 'sqlite' && {
    db: sqliteAdapter({
      client: { url: `file:${join(mkdtempSync(join(tmpdir(), 'tenancy-')), 'app.db')}` },
      transactionOptions: {},
    }),
  }),
  collections: [
    {
      slug: 'users',
      auth: true,
      fields: [
        { name: 'name', type: 'text' },
        { name: 'robot', type: 'checkbox' },
        { name: 'staff', type: 'checkbox', access: locked },
      ],
    },
    { slug: 'customers', auth: true, fields: [] },
    {
      slug: 'notes',
      fields: [{ name: 'title', type: 'text' }],
    },
    tenantScoped(
      {
        slug: 'reports',
        access: { read: ({ req }) => Boolean(req.user) },
        fields: [
          { name: 'title', type: 'text' },
          { name: 'team', type: 'relationship', relationTo: 'teams' },
        ],
      },
      { roles: { read: 'editor', delete: 'owner' } },
    ),
  ],
  plugins: [
    tenancyPlugin({
      tenantsSlug: 'teams',
      membersSlug: 'teamMembers',
      tenantField: 'team',
      collections: { notes: true },
      tenants: {
        fields: [
          { name: 'motto', type: 'text' },
          { name: 'plan', type: 'select', options: ['free', 'pro'], access: locked },
        ],
        hooks: {
          beforeChange: [({ data }) => ({ ...data, motto: data.motto ?? 'Onward' })],
        },
      },
      isSuperUser: (req) => req.user?.collection === 'users' && req.user.staff === true,
      requestTenant: async (req) => {
        await Promise.resolve();

        return (req.user as { onlyTenant?: number | string } | null)?.onlyTenant;
      },
      personalTenant: { skip: (user) => user.robot === true },
    }),
  ],
});
