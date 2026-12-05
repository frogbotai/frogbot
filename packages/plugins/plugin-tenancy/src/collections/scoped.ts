import type {
  CollectionBeforeOperationHook,
  CollectionConfig,
  Field,
  FrogBotRequest,
} from 'frogbot';

import {
  includesID,
  inTenants,
  isTenancySuperUser,
  memberID,
  relationID,
  tenantsAt,
} from '../access.js';
import type {
  TenancyResolvedOptions,
  TenantRole,
  TenantScopedOperation,
  TenantScopedOptions,
} from '../types.js';
import { bothAccess, never } from './utilities.js';

const scopedKey = Symbol.for('frogbot.plugin-tenancy.scoped');

type CustomWithScope = { [scopedKey]?: TenantScopedOptions };

const defaultRoles: Record<TenantScopedOperation, TenantRole> = {
  read: 'viewer',
  create: 'editor',
  update: 'editor',
  delete: 'admin',
};

type AccessArgs = { req: FrogBotRequest; data?: Record<string, unknown> };

type Access = (args: AccessArgs) => unknown;

/**
 * Marks a collection's documents as each belonging to one tenant. `tenancyPlugin` then adds the tenant field (or
 * locks yours), ANDs every access operation with tenant membership and fills the tenant on create. The same as
 * listing the collection in the plugin's `collections` option.
 *
 * @example
 * collections: [tenantScoped({ slug: 'notes', fields: [{ name: 'title', type: 'text' }] }, { roles: { delete: 'editor' } })]
 */
export function tenantScoped(
  collection: CollectionConfig,
  options: TenantScopedOptions = {},
): CollectionConfig {
  return { ...collection, custom: { ...collection.custom, [scopedKey]: options } };
}

/** The scope `tenantScoped` put on the collection, if any. */
export function scopeOf(collection: CollectionConfig): TenantScopedOptions | undefined {
  return (collection.custom as CustomWithScope | undefined)?.[scopedKey];
}

const named = (field: Field, name: string) => 'name' in field && field.name === name;

/** The collection with tenant scoping applied: the tenant field, membership on every access and a default tenant. */
export function scopeCollection(
  collection: CollectionConfig,
  scope: TenantScopedOptions,
  options: TenancyResolvedOptions,
): CollectionConfig {
  const { tenantsSlug, authCollection, membersSlug } = options;
  const name = scope.field ?? options.tenantField;
  const roles = { ...defaultRoles, ...scope.roles };
  const superUser = scope.superUser !== false;
  const where = `[plugin-tenancy] collections.${collection.slug}`;

  if ([tenantsSlug, membersSlug, authCollection].includes(collection.slug)) {
    throw new Error(`${where}: the plugin's own and auth collections can't be tenant-scoped.`);
  }

  const declared = collection.fields.find((field) => named(field, name));

  if (
    declared &&
    (declared.type !== 'relationship' ||
      declared.relationTo !== tenantsSlug ||
      ('hasMany' in declared && declared.hasMany))
  ) {
    throw new Error(`${where}: field '${name}' must be a single relationship to '${tenantsSlug}'.`);
  }

  const isSuper = async (req: FrogBotRequest) => superUser && (await isTenancySuperUser(req));

  const signedIn: Access = async ({ req }) =>
    memberID(req, options) !== undefined || (await isSuper(req));

  const wrap = (mine: Access | undefined, role: TenantRole, path = name): Access => {
    const own = mine ?? signedIn;

    return async (args) => {
      const result = await own(args);
      if (!result) return false;
      if (await isSuper(args.req)) return result;

      return bothAccess(result, await inTenants(path, { role })({ req: args.req }));
    };
  };

  const access = (collection.access ?? {}) as Record<string, Access | undefined>;

  const create: Access = async (args) => {
    const result = await (access.create ?? signedIn)(args);
    if (!result) return false;
    if (await isSuper(args.req)) return result;

    const ids = await tenantsAt(args.req, roles.create);
    const tenant = args.data?.[name];
    if (tenant === undefined || tenant === null) return ids.length > 0 && result;

    return includesID(ids, tenant) && result;
  };

  const tenantField: Field = {
    admin: { position: 'sidebar' },
    ...declared,
    name,
    type: 'relationship',
    relationTo: tenantsSlug,
    hasMany: false,
    required: true,
    index: true,
    access: { ...(declared && 'access' in declared ? declared.access : {}), update: never },
    filterOptions: async ({ req }) =>
      !req.user || (await isSuper(req)) || inTenants('id', { role: roles.create })({ req }),
  } as Field;

  const fillTenant: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
    if (operation !== 'create' || !args.data || relationID(args.data[name]) !== undefined) {
      return args;
    }

    const ids = await tenantsAt(req, roles.create);
    if (ids.length === 1) args.data = { ...args.data, [name]: ids[0] };

    return args;
  };

  return {
    ...collection,
    access: {
      ...collection.access,
      read: wrap(access.read, roles.read),
      readVersions: wrap(access.readVersions ?? access.read, roles.read, `version.${name}`),
      update: wrap(access.update, roles.update),
      validate: wrap(access.validate ?? access.update, roles.update),
      unlock: wrap(access.unlock ?? access.update, roles.update),
      delete: wrap(access.delete, roles.delete),
      create,
    } as CollectionConfig['access'],
    hooks: {
      ...collection.hooks,
      beforeOperation: [fillTenant, ...(collection.hooks?.beforeOperation ?? [])],
    },
    fields: declared
      ? collection.fields.map((field) => (named(field, name) ? tenantField : field))
      : [...collection.fields, tenantField],
  };
}
