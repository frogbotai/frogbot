import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { multiTenantPlugin } from '@payloadcms/plugin-multi-tenant';
import { buildConfig } from 'frogbot';

import { projectsSlug, tenantsSlug } from '../shared';

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || 'browser-multi-tenant-secret',
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || 'file:./frogbot.db' } }),
  typescript: { autoGenerate: false },
  admin: { importMap: { autoGenerate: false } },
  collections: [
    { slug: 'users', auth: true, fields: [] },
    {
      slug: tenantsSlug,
      admin: { useAsTitle: 'name' },
      fields: [{ name: 'name', type: 'text', required: true }],
    },
    {
      slug: projectsSlug,
      admin: { useAsTitle: 'title' },
      fields: [{ name: 'title', type: 'text', required: true }],
    },
  ],
  plugins: [
    multiTenantPlugin({
      collections: { [projectsSlug]: {} },
      tenantsSlug,
      userHasAccessToAllTenants: () => true,
    }),
  ],
});
