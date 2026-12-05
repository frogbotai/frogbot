import { randomBytes } from 'node:crypto';

import type { CollectionConfig, Field, FrogBotRequest } from 'frogbot';
import { APIError } from 'frogbot';

import {
  forgetTenants,
  inTenants,
  isTenancySuperUser,
  limitedTenant,
  memberID,
  orNothing,
  superUserOr,
} from '../access.js';
import type { TenancyResolvedOptions } from '../types.js';
import { trustedNewOwner } from './owner.js';
import { mergeCollection, never, tenantNoun } from './utilities.js';

export function slugify(name: unknown, fallback: string): string {
  const slug = String(name ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');

  return slug || fallback;
}

async function uniqueSlug(req: FrogBotRequest, tenantsSlug: string, base: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${randomBytes(3).toString('hex')}`;

    const { totalDocs } = await req.frogbot.count({
      collection: tenantsSlug,
      where: { slug: { equals: slug } },
      overrideAccess: true,
      req,
    });

    if (totalDocs === 0) return slug;
  }

  return `${base}-${randomBytes(6).toString('hex')}`;
}

export function tenantsCollection(options: TenancyResolvedOptions): CollectionConfig {
  const { tenantsSlug, membersSlug, tenantField } = options;
  const fallbackSlug = slugify(tenantNoun(options), 'tenant');

  const fields: Field[] = [
    { name: 'name', type: 'text', required: true },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      access: { create: never, update: never },
      admin: { readOnly: true },
    },
  ];

  const membersJoin: Field = {
    name: 'members',
    type: 'join',
    collection: membersSlug,
    on: tenantField,
  };

  const base: CollectionConfig = {
    slug: tenantsSlug,
    versions: false,
    admin: { useAsTitle: 'name', icon: 'building' },
    access: {
      read: superUserOr(orNothing(inTenants('id'))),
      create: async ({ req }) =>
        (await isTenancySuperUser(req)) ||
        (memberID(req, options) !== undefined && (await limitedTenant(req)) === undefined),
      update: superUserOr(inTenants('id', { role: 'admin' })),
      delete: never,
    },
    hooks: {
      beforeValidate: [
        async ({ data, operation, req }) => {
          if (operation === 'create' && data) {
            data.slug = await uniqueSlug(req, tenantsSlug, slugify(data.name, fallbackSlug));
          }

          return data;
        },
      ],
      afterChange: [
        async ({ doc, operation, req }) => {
          if (operation !== 'create') return doc;

          const id = memberID(req, options);
          const owner =
            id === undefined
              ? trustedNewOwner(req)
              : { id, email: (req.user as { email?: unknown }).email };

          if (!owner) return doc;

          if (typeof owner.email !== 'string' || !owner.email) {
            throw new APIError(
              `A ${tenantNoun(options)}'s Owner needs an email address.`,
              400,
              undefined,
              true,
            );
          }

          await req.frogbot.create({
            collection: membersSlug,
            data: { [tenantField]: doc.id, email: owner.email, user: owner.id, role: 'owner' },
            overrideAccess: true,
            req,
          });

          forgetTenants(req);

          return doc;
        },
      ],
    },
    fields,
  };

  return mergeCollection(base, options.tenants, [membersJoin], ['slug']);
}
