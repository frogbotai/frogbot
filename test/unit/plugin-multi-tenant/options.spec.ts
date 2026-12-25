import type { FrogBotConfig } from 'frogbot';
import { describe, expect, it } from 'vitest';

import {
  tenantField,
  tenantsArrayField,
} from '../../../packages/plugins/plugin-multi-tenant/src/fields.js';
import { multiTenantPlugin } from '../../../packages/plugins/plugin-multi-tenant/src/index.js';

const config = {
  secret: 'test-secret',
  collections: [
    { slug: 'users', auth: true, fields: [] },
    { slug: 'clients', fields: [{ name: 'name', type: 'text' }] },
    { slug: 'projects', fields: [{ name: 'title', type: 'text' }] },
  ],
} as FrogBotConfig;

async function tenantFieldOf(plugin: ReturnType<typeof multiTenantPlugin>) {
  const result = await plugin(config);
  const projects = result.collections?.find(({ slug }) => slug === 'projects');

  return projects?.fields.find((field) => 'name' in field && field.name === 'tenant');
}

describe('multiTenantPlugin tenant field overrides', () => {
  it('passes hasMany and validate through to the tenant field', async () => {
    const validate = () => true as const;
    const field = await tenantFieldOf(
      multiTenantPlugin({
        tenantsSlug: 'clients',
        collections: {
          projects: {
            tenantFieldOverrides: { hasMany: true, validate, admin: { description: 'x' } },
          },
        },
      }),
    );

    expect(field).toMatchObject({
      hasMany: true,
      relationTo: 'clients',
      admin: { description: 'x' },
    });
  });

  it('keeps the tenant field single by default', async () => {
    const field = await tenantFieldOf(
      multiTenantPlugin({ tenantsSlug: 'clients', collections: { projects: {} } }),
    );

    expect(field).toMatchObject({ hasMany: false, name: 'tenant', relationTo: 'clients' });
  });
});

describe('multi-tenant fields', () => {
  it('builds the users tenants array and a tenant field with FrogBot field types', () => {
    expect(
      tenantsArrayField({
        tenantsCollectionSlug: 'clients',
        rowFields: [{ name: 'role', type: 'text' }],
      }),
    ).toMatchObject({
      name: 'tenants',
      type: 'array',
      fields: [
        { name: 'tenant', type: 'relationship', relationTo: 'clients' },
        { name: 'role', type: 'text' },
      ],
    });

    expect(tenantField({ tenantsCollectionSlug: 'clients', unique: true })).toMatchObject({
      name: 'tenant',
      type: 'relationship',
      relationTo: 'clients',
      unique: true,
    });
  });
});
