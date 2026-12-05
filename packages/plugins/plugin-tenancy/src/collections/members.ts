import type { CollectionConfig, FrogBotRequest, Where } from 'frogbot';
import { APIError } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

import {
  adminsTenant,
  forgetTenants,
  includesID,
  inTenants,
  isTenancySuperUser,
  limitedTenant,
  memberID,
  myTenants,
  orNothing,
  relationID,
  superUserOr,
} from '../access.js';
import { type TenancyResolvedOptions, type TenantRole, tenantRoles } from '../types.js';
import {
  deletingTenant,
  handingOver,
  isFlagged,
  keepOneOwner,
  lockTenant,
  ownerMessages,
} from './owner.js';
import { mergeCollection, never, tenantNoun } from './utilities.js';

const roleLabels: Record<TenantRole, string> = {
  viewer: 'Viewer',
  editor: 'Editor',
  admin: 'Admin',
  owner: 'Owner',
};

/** The members collection: who is in each tenant, at which role, with exactly one Owner per tenant. */
export function membersCollection(options: TenancyResolvedOptions): CollectionConfig {
  const { authCollection, membersSlug, tenantsSlug, tenantField, handover } = options;

  const noun = tenantNoun(options);
  const refuse = (message: string, status: number) =>
    new APIError(message, status, undefined, true);

  const me = (req: FrogBotRequest) => relationID(memberID(req, options));

  const rowsOf = async (req: FrogBotRequest, where: Where) => {
    const { docs } = await req.frogbot.find({
      collection: membersSlug,
      where,
      depth: 0,
      pagination: false,
      overrideAccess: true,
      req,
    });

    return docs.map((doc): Record<string, unknown> => ({ ...doc }));
  };

  const guardOwnerRows = async (
    req: FrogBotRequest,
    rows: Record<string, unknown>[],
    overrideAccess: boolean,
  ) => {
    const owner = rows.find(({ role }) => role === 'owner');
    if (!owner) return;
    const self = me(req);
    const own =
      overrideAccess ||
      (self !== undefined && relationID(owner.user) === self) ||
      (await isTenancySuperUser(req));

    if (own) throw refuse(ownerMessages.handOverFirst(noun), 409);
    throw refuse(ownerMessages.ownerOnly(noun), 403);
  };

  const guardLastMember = async (req: FrogBotRequest, rows: Record<string, unknown>[]) => {
    const self = me(req);
    if (self === undefined) return;

    for (const row of rows) {
      if (relationID(row.user) !== self) continue;
      const others = await req.frogbot.count({
        collection: membersSlug,
        where: {
          [tenantField]: { equals: relationID(row[tenantField]) },
          user: { exists: true },
          id: { not_equals: row.id },
        },
        overrideAccess: true,
        req,
      });

      if (others.totalDocs === 0) throw refuse(ownerMessages.lastMember(noun), 409);
    }
  };

  const guardNewOwner = async (req: FrogBotRequest, data: Record<string, unknown>) => {
    if (data.role !== 'owner') return;
    const owners = await req.frogbot.count({
      collection: membersSlug,
      where: {
        [tenantField]: { equals: relationID(data[tenantField]) },
        role: { equals: 'owner' },
      },
      overrideAccess: true,
      req,
    });

    if (owners.totalDocs > 0 || !data.user) {
      throw refuse(ownerMessages.onlyByHandover(noun, handover), 400);
    }
  };

  const base: CollectionConfig = {
    slug: membersSlug,
    versions: false,
    admin: { useAsTitle: 'email', icon: 'people' },
    access: {
      read: superUserOr(orNothing(inTenants(tenantField))),
      create: async ({ req, data }) => {
        if (await isTenancySuperUser(req)) return true;
        if (memberID(req, options) === undefined) return false;
        const { admin } = await myTenants(req);
        const tenant = data?.[tenantField];
        if (tenant === undefined || tenant === null) return admin.length > 0;

        return includesID(admin, tenant);
      },
      update: superUserOr(inTenants(tenantField, { role: 'admin' })),
      delete: superUserOr(async ({ req }) => {
        const self = memberID(req, options);
        if (self === undefined) return false;
        const admin = await inTenants(tenantField, { role: 'admin' })({ req });

        const only = await limitedTenant(req);
        const own: Where = { user: { equals: self } };
        const leave: Where =
          only === undefined ? own : { and: [own, { [tenantField]: { equals: only } }] };

        return admin ? { or: [admin, leave] } : leave;
      }),
    },
    indexes: [{ fields: [tenantField, 'email'], unique: true }],
    hooks: {
      beforeOperation: [
        async ({ args, collection, operation, overrideAccess, req }) => {
          if (isFlagged(req, handingOver)) return args;
          const byID = 'id' in args && args.id;
          const bulk = 'where' in args && args.where && !byID;
          const role = operation === 'update' ? args.data?.role : undefined;

          if (role === 'owner') throw refuse(ownerMessages.onlyByHandover(noun, handover), 400);
          if (!(byID || bulk) || !(operation === 'delete' || role !== undefined)) {
            return args;
          }

          let where: Where = byID
            ? { id: { equals: args.id } }
            : 'where' in args
              ? (args.where as Where)
              : {};

          if (!overrideAccess) {
            if (!req.user) return args;
            const access = await collection.access[operation === 'delete' ? 'delete' : 'update']?.({
              req: toPayloadRequest(req),
              slug: collection.slug,
            });

            if (!access) return args;
            if (access !== true) where = { and: [where, access] };
          }

          const rows = await rowsOf(req, where);

          for (const tenant of new Set(rows.map((row) => relationID(row[tenantField])))) {
            await lockTenant(req, tenant, tenantsSlug, noun);
          }

          if (!(overrideAccess && isFlagged(req, deletingTenant))) {
            if (operation === 'delete' && !overrideAccess) await guardLastMember(req, rows);
            const changed = role === undefined ? rows : rows.filter((row) => row.role !== role);
            await guardOwnerRows(req, changed, Boolean(overrideAccess));
          }

          return args;
        },
      ],
      beforeValidate: [
        ({ data }) => {
          if (typeof data?.email === 'string') {
            data.email = data.email.trim().toLowerCase();
          }

          return data;
        },
      ],
      beforeChange: [
        async ({ data, operation, req }) => {
          if (operation === 'create' && !isFlagged(req, handingOver)) {
            await guardNewOwner(req, data);
          }

          return data;
        },
      ],
      afterChange: [
        async ({ doc, previousDoc, req }) => {
          const touchesOwner = doc.role === 'owner' || previousDoc?.role === 'owner';
          if (touchesOwner && !isFlagged(req, handingOver)) {
            await keepOneOwner(req, doc[tenantField], options, noun);
          }

          forgetTenants(req);

          return doc;
        },
      ],
      afterDelete: [
        async ({ doc, req }) => {
          if (doc.role === 'owner' && !isFlagged(req, deletingTenant)) {
            await keepOneOwner(req, doc[tenantField], options, noun);
          }

          forgetTenants(req);

          return doc;
        },
      ],
    },
    fields: [
      {
        name: tenantField,
        type: 'relationship',
        relationTo: tenantsSlug,
        required: true,
        index: true,
        access: { update: never },
      },
      {
        name: 'email',
        type: 'email',
        required: true,
        access: { update: never },
      },
      {
        name: 'user',
        type: 'relationship',
        relationTo: authCollection,
        index: true,
        access: {
          create: never,
          update: never,
          read: async ({ req, doc, data }) => {
            const row = doc ?? data;

            return (
              (await isTenancySuperUser(req)) ||
              (me(req) !== undefined && relationID(row?.user) === me(req)) ||
              (await adminsTenant(req, row?.[tenantField]))
            );
          },
        },
        admin: { readOnly: true },
      },
      {
        name: 'role',
        type: 'select',
        options: tenantRoles.map((value) => ({ label: roleLabels[value], value })),
        defaultValue: 'viewer',
        required: true,
        access: { update: ({ doc, data }) => (doc ?? data)?.role !== 'owner' },
        filterOptions: ({ data, options: choices }) =>
          data?.role === 'owner'
            ? choices
            : choices.filter(
                (choice) => (typeof choice === 'string' ? choice : choice.value) !== 'owner',
              ),
      },
    ],
  };

  return mergeCollection(base, options.members, [], [tenantField, 'email', 'user', 'role']);
}
