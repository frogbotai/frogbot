import { fileURLToPath } from 'node:url';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import type { Access, CollectionConfig } from 'frogbot';
import { buildConfig } from 'frogbot';

export const databasePath = fileURLToPath(new URL('./palette.db', import.meta.url));
export const staticDir = fileURLToPath(new URL('./media', import.meta.url));

type PaletteUser = { tenant?: string };

const readTenant: Access = ({ req }) => {
  const tenant = (req.user as PaletteUser | null)?.tenant;

  return tenant ? { tenant: { equals: tenant } } : true;
};

const tenantAccess: CollectionConfig['access'] = {
  create: () => true,
  delete: () => true,
  read: readTenant,
  update: () => true,
};

const Users: CollectionConfig = {
  slug: 'palette-users',
  auth: true,
  access: { create: () => true, delete: () => true, read: () => true, update: () => true },
  fields: [{ name: 'tenant', type: 'text' }],
};

const Companies: CollectionConfig = {
  slug: 'companies',
  access: tenantAccess,
  fields: [
    { name: 'name', type: 'text' },
    { name: 'code', type: 'text', access: { read: () => false } },
    { name: 'tenant', type: 'text' },
  ],
};

const Media: CollectionConfig = {
  slug: 'media',
  access: tenantAccess,
  upload: { staticDir },
  fields: [
    { name: 'alt', type: 'text' },
    { name: 'tenant', type: 'text' },
  ],
};

const Covers: CollectionConfig = {
  slug: 'covers',
  access: tenantAccess,
  defaultPopulate: { alt: true },
  upload: { staticDir: `${staticDir}/covers` },
  fields: [
    { name: 'alt', type: 'text' },
    { name: 'tenant', type: 'text' },
  ],
};

const Posts: CollectionConfig = {
  slug: 'posts',
  access: tenantAccess,
  admin: { useAsTitle: 'name' },
  fields: [
    { name: 'name', type: 'text' },
    { name: 'note', type: 'text' },
    { name: 'tenant', type: 'text' },
    { name: 'hero', type: 'upload', relationTo: 'covers' },
  ],
  search: { content: { lexical: { fields: ['name'] } } },
};

const Deals: CollectionConfig = {
  slug: 'deals',
  access: tenantAccess,
  admin: {
    useAsTitle: 'name',
    useAsSubtitle: ['companyName', 'companyCode', 'region', 'meta.stage'],
  },
  fields: [
    { name: 'name', type: 'text' },
    { name: 'region', type: 'text' },
    { name: 'tenant', type: 'text' },
    { name: 'meta', type: 'group', fields: [{ name: 'stage', type: 'text' }] },
    { name: 'company', type: 'relationship', relationTo: 'companies' },
    { name: 'logo', type: 'upload', relationTo: 'media' },
    { name: 'companyName', type: 'text', virtual: 'company.name' },
    { name: 'companyCode', type: 'text', virtual: 'company.code' },
  ],
  search: { content: { lexical: { fields: ['name'] } } },
};

export default buildConfig({
  secret: 'palette-sqlite-test',
  db: sqliteAdapter({ client: { url: `file:${databasePath}` }, transactionOptions: {} }),
  typescript: { autoGenerate: false },
  collections: [Users, Companies, Media, Covers, Deals, Posts],
});
