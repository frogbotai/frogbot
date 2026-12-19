import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { multiTenantPlugin } from '@frogbotai/plugin-multi-tenant';
import { buildConfig } from 'frogbot';

import { adminEmail, projectsSlug, settingsSlug, tasksSlug, tenantsSlug } from '../shared';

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
    {
      slug: tasksSlug,
      admin: { useAsTitle: 'title' },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'project', type: 'relationship', relationTo: projectsSlug },
      ],
    },
    {
      slug: settingsSlug,
      admin: { useAsTitle: 'greeting' },
      fields: [{ name: 'greeting', type: 'text' }],
    },
  ],
  plugins: [
    multiTenantPlugin({
      collections: { [projectsSlug]: {}, [tasksSlug]: {}, [settingsSlug]: { isGlobal: true } },
      tenantSelectorLabel: 'Brand',
      tenantsSlug,
      userHasAccessToAllTenants: (user) => user.email === adminEmail,
    }),
  ],
});
