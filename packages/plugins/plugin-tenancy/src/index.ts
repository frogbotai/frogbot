import {
  APIError,
  type CollectionConfig,
  definePlugin,
  type FrogBotConfig,
  type FrogBotRequest,
  type Plugin,
} from 'frogbot';

import { includesID, limitedTenant, myTenants, relationID, withTenancyOptions } from './access.js';
import { membersCollection } from './collections/members.js';
import { ownerMessages } from './collections/owner.js';
import { scopeCollection, scopeOf } from './collections/scoped.js';
import { tenantsCollection } from './collections/tenants.js';
import { tenantNoun } from './collections/utilities.js';
import { afterSignIn } from './hooks/afterSignIn.js';
import type { TenancyPluginOptions, TenancyResolvedOptions, TenantScopedOptions } from './types.js';

export {
  adminsTenant,
  forgetTenants,
  inTenants,
  isTenancySuperUser,
  limitedTenant,
  memberID,
  myTenants,
  ownsTenant,
  roleAtLeast,
  superUserOr,
  tenancyOptions,
  tenantRole,
  tenantsAt,
} from './access.js';
export {
  deleteTenant,
  type DeleteTenantResult,
  type HandOverResult,
  handOverTenant,
  ownerMessages,
  type TenantActor,
} from './collections/owner.js';
export { tenantScoped } from './collections/scoped.js';
export { personalTenantName } from './hooks/afterSignIn.js';
export type {
  AssignableRole,
  ClaimInvitesArgs,
  PersonalTenantOptions,
  TenancyPluginOptions,
  TenancyResolvedOptions,
  TenantID,
  TenantMemberships,
  TenantRole,
  TenantScopedOperation,
  TenantScopedOptions,
  TenantUser,
} from './types.js';
export { assignableRoles, tenantRoles } from './types.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-tenancy': TenancyResolvedOptions;
  }
}

function teamMemoryScope(options: TenancyResolvedOptions) {
  return async ({ req, chat }: { req: FrogBotRequest; chat?: Record<string, unknown> }) => {
    const tenant = (await limitedTenant(req)) ?? relationID(chat?.[options.tenantField]);
    if (tenant === undefined) return undefined;

    return includesID((await myTenants(req)).all, tenant) ? tenant : undefined;
  };
}

function withTeamMemory(
  config: FrogBotConfig,
  options: TenancyResolvedOptions,
): FrogBotConfig['memory'] {
  const { memory } = config;
  if (!memory || options.memory === false || memory.scopes?.team) return memory;

  return { ...memory, scopes: { ...memory.scopes, team: teamMemoryScope(options) } };
}

function withMembers(auth: CollectionConfig, options: TenancyResolvedOptions): CollectionConfig {
  const { membersSlug } = options;
  const noun = tenantNoun(options);

  return {
    ...auth,
    hooks: {
      ...auth.hooks,
      afterLogin: [...(auth.hooks?.afterLogin ?? []), afterSignIn(options)],
      beforeDelete: [
        ...(auth.hooks?.beforeDelete ?? []),
        async ({ id, req }) => {
          const { totalDocs } = await req.frogbot.count({
            collection: membersSlug,
            where: { user: { equals: id }, role: { equals: 'owner' } },
            overrideAccess: true,
            req,
          });

          if (totalDocs > 0) {
            throw new APIError(ownerMessages.ownsTenants(noun), 409, undefined, true);
          }

          await req.frogbot.delete({
            collection: membersSlug,
            where: { user: { equals: id } },
            overrideAccess: true,
            req,
          });
        },
      ],
    },
  };
}

const tenancy = definePlugin<TenancyResolvedOptions>({
  slug: 'plugin-tenancy',
  order: 200,
  plugin: ({ config, options: given }) => {
    const { authCollection, tenantsSlug, membersSlug } = given;
    const auth = config.collections.find(({ slug }) => slug === authCollection);

    if (!auth || auth.auth === undefined || auth.auth === false) {
      throw new Error(
        `[plugin-tenancy] Auth collection '${authCollection}' must exist and have auth enabled.`,
      );
    }

    const taken = config.collections.find(({ slug }) => [tenantsSlug, membersSlug].includes(slug));

    if (taken) {
      throw new Error(
        `[plugin-tenancy] Collection '${taken.slug}' already exists; extend it through the plugin's options.`,
      );
    }

    for (const slug of Object.keys(given.collections ?? {})) {
      if (!config.collections.some((collection) => collection.slug === slug)) {
        throw new Error(`[plugin-tenancy] collections.${slug}: no such collection.`);
      }
    }

    const scopes = new Map<string, TenantScopedOptions>();

    for (const collection of config.collections) {
      const listed = given.collections?.[collection.slug];
      const scope = listed === true ? {} : (listed ?? scopeOf(collection));
      if (!scope) continue;
      if (collection === auth) {
        throw new Error(
          `[plugin-tenancy] collections.${collection.slug}: the auth collection can't be tenant-scoped.`,
        );
      }

      scopes.set(collection.slug, scope);
    }

    const options: TenancyResolvedOptions = {
      ...given,
      verifiesEmail: typeof auth.auth === 'object' && Boolean(auth.auth.verify),
      scopedCollections: Object.fromEntries(
        [...scopes].map(([slug, scope]) => [slug, scope.field ?? given.tenantField]),
      ),
    };

    const memory = withTeamMemory(config, options);

    return {
      ...config,
      custom: withTenancyOptions(config.custom, options),
      ...(memory ? { memory } : {}),
      collections: config.collections.flatMap((collection) => {
        if (collection === auth) {
          return [
            withMembers(auth, options),
            tenantsCollection(options),
            membersCollection(options),
          ];
        }

        const scope = scopes.get(collection.slug);

        return [scope ? scopeCollection(collection, scope, options) : collection];
      }),
    };
  },
});

/**
 * Tenants and their members: a user belongs to a tenant through a member row with the role `owner`, `admin`, `editor`
 * or `viewer`. Each tenant has exactly one `owner`, its creator until they hand it over. Collections listed in
 * `collections` (or wrapped in `tenantScoped()`) keep each document in one tenant.
 *
 * @example
 * plugins: [tenancyPlugin({ tenantsSlug: 'teams', tenantField: 'team', collections: { notes: true } })]
 */
export function tenancyPlugin(options: TenancyPluginOptions = {}): Plugin {
  const { personalTenant, ...rest } = options;

  return tenancy({
    ...rest,
    authCollection: options.authCollection ?? 'users',
    tenantsSlug: options.tenantsSlug ?? 'tenants',
    membersSlug: options.membersSlug ?? 'members',
    tenantField: options.tenantField ?? 'tenant',
    personalTenant: personalTenant === true ? {} : personalTenant || undefined,
  });
}
