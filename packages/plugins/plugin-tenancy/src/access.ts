import type { FrogBotConfig, FrogBotRequest, Where } from 'frogbot';

import {
  type TenancyResolvedOptions,
  type TenantID,
  type TenantMemberships,
  type TenantRole,
  tenantRoles,
} from './types.js';

const optionsKey = Symbol.for('frogbot.plugin-tenancy');
const cacheKey = 'pluginTenancyMemberships';

type CustomWithTenancy = { [optionsKey]?: TenancyResolvedOptions };

type MembershipCache = {
  only: Promise<string | undefined>;
  memberships?: Promise<TenantMemberships>;
};

const none = (): TenantMemberships => ({ all: [], editable: [], admin: [], owner: [] });

export function withTenancyOptions(
  custom: FrogBotConfig['custom'],
  options: TenancyResolvedOptions,
): NonNullable<FrogBotConfig['custom']> {
  return { ...custom, [optionsKey]: options };
}

/** The options of the `tenancyPlugin` in the request's config. */
export function tenancyOptions(req: FrogBotRequest): TenancyResolvedOptions {
  const custom = req.frogbot?.config?.custom as CustomWithTenancy | undefined;
  const options = custom?.[optionsKey];

  if (!options) {
    throw new Error('[plugin-tenancy] tenancyPlugin() is not in the config.');
  }

  return options;
}

export function relationID(value: unknown): string | undefined {
  if (value && typeof value === 'object' && 'id' in value) {
    return relationID(value.id);
  }

  if (typeof value === 'number' || (typeof value === 'string' && value)) {
    return String(value);
  }

  return undefined;
}

/** The ID as stored, a number or a string, of a relationship value or a document. */
export function rawID(value: unknown): TenantID | undefined {
  if (value && typeof value === 'object' && 'id' in value) return rawID(value.id);
  if (typeof value === 'number' || (typeof value === 'string' && value)) return value;

  return undefined;
}

export function includesID(ids: TenantID[], value: unknown): boolean {
  const id = relationID(value);

  return id !== undefined && ids.some((candidate) => String(candidate) === id);
}

/**
 * The signed-in member's user ID, or `undefined` when nobody is signed in or the user signed in through another auth
 * collection, whose IDs can collide with the members' own.
 *
 * @example
 * const id = memberID(req);
 */
export function memberID(
  req: FrogBotRequest,
  options: TenancyResolvedOptions = tenancyOptions(req),
): TenantID | undefined {
  const user = req.user as { collection?: unknown; id?: unknown } | null | undefined;
  if (!user || user.collection !== options.authCollection) return undefined;

  const { id } = user;

  return typeof id === 'number' || (typeof id === 'string' && id) ? id : undefined;
}

function identityKey(req: FrogBotRequest, options: TenancyResolvedOptions): string | undefined {
  const id = memberID(req, options);

  return id === undefined ? undefined : `${cacheKey}:${options.authCollection}:${String(id)}`;
}

function entry(req: FrogBotRequest, options: TenancyResolvedOptions): MembershipCache | undefined {
  const key = identityKey(req, options);
  if (key === undefined) return undefined;

  const cached = req.context[key] as MembershipCache | undefined;
  if (cached) return cached;

  const only = Promise.resolve(options.requestTenant?.(req)).then((value) =>
    value === undefined || value === null ? undefined : relationID(value),
  );

  const created: MembershipCache = { only };
  req.context[key] = created;

  return created;
}

function load(req: FrogBotRequest, options: TenancyResolvedOptions): MembershipCache | undefined {
  const cached = entry(req, options);
  if (!cached || cached.memberships) return cached;

  const { membersSlug, tenantField } = options;

  cached.memberships = cached.only.then(async (limit) => {
    const { docs } = await req.frogbot.find({
      collection: membersSlug,
      where: {
        user: { equals: memberID(req, options) },
        ...(limit === undefined ? {} : { [tenantField]: { equals: limit } }),
      },
      depth: 0,
      pagination: false,
      overrideAccess: true,
      req,
    });

    const rows = docs.map((doc): Record<string, unknown> => ({ ...doc }));
    const withRole = (roles: TenantRole[]) =>
      rows.flatMap((row) =>
        roles.includes(row.role as TenantRole) ? (rawID(row[tenantField]) ?? []) : [],
      );

    return {
      all: rows.flatMap((row) => rawID(row[tenantField]) ?? []),
      editable: withRole(['editor', 'admin', 'owner']),
      admin: withRole(['admin', 'owner']),
      owner: withRole(['owner']),
    };
  });

  return cached;
}

/**
 * The tenants the signed-in member belongs to (`all`), edits (`editable`: editor and up), admins (`admin`: admin or
 * owner) and owns (`owner`), read once per request and per user. A request limited to one tenant (`requestTenant`)
 * gets that one at most.
 *
 * @example
 * const { all } = await myTenants(req);
 */
export function myTenants(req: FrogBotRequest): Promise<TenantMemberships> {
  return load(req, tenancyOptions(req))?.memberships ?? Promise.resolve(none());
}

/** The tenant the request is limited to by `requestTenant`, or `undefined` when it isn't limited. */
export async function limitedTenant(req: FrogBotRequest): Promise<string | undefined> {
  const options = tenancyOptions(req);
  const cached = entry(req, options);
  if (cached) return cached.only;

  const value = await options.requestTenant?.(req);

  return value === undefined || value === null ? undefined : relationID(value);
}

/** Drops the request's memberships, so the next `myTenants` reads them again after a change. */
export function forgetTenants(req: FrogBotRequest): void {
  for (const key of Object.keys(req.context)) {
    if (key === cacheKey || key.startsWith(`${cacheKey}:`)) delete req.context[key];
  }
}

const idsAt = (memberships: TenantMemberships, role: TenantRole): TenantID[] =>
  ({
    viewer: memberships.all,
    editor: memberships.editable,
    admin: memberships.admin,
    owner: memberships.owner,
  })[role];

/** The tenant IDs where the signed-in member holds at least `role`. */
export async function tenantsAt(req: FrogBotRequest, role: TenantRole): Promise<TenantID[]> {
  return idsAt(await myTenants(req), role);
}

/** The signed-in member's role in the tenant, given its ID or the document, or `null` outside it. */
export async function tenantRole(req: FrogBotRequest, tenant: unknown): Promise<TenantRole | null> {
  const memberships = await myTenants(req);
  if (includesID(memberships.owner, tenant)) return 'owner';
  if (includesID(memberships.admin, tenant)) return 'admin';
  if (includesID(memberships.editable, tenant)) return 'editor';
  if (includesID(memberships.all, tenant)) return 'viewer';

  return null;
}

/** Whether `role` is `least` or above it, such as an owner for `admin`. */
export function roleAtLeast(role: TenantRole | null | undefined, least: TenantRole): boolean {
  return (
    role !== null && role !== undefined && tenantRoles.indexOf(role) >= tenantRoles.indexOf(least)
  );
}

/** Whether the signed-in member owns the tenant, given its ID or the document. */
export async function ownsTenant(req: FrogBotRequest, tenant: unknown): Promise<boolean> {
  return includesID((await myTenants(req)).owner, tenant);
}

/** Whether the signed-in member is an admin of the tenant, or its owner, given its ID or the document. */
export async function adminsTenant(req: FrogBotRequest, tenant: unknown): Promise<boolean> {
  return includesID((await myTenants(req)).admin, tenant);
}

/** Whether the request's user is a super user by the plugin's `isSuperUser`. */
export async function isTenancySuperUser(req: FrogBotRequest): Promise<boolean> {
  const { isSuperUser } = tenancyOptions(req);

  return Boolean(req.user && (await isSuperUser?.(req)));
}

/**
 * Access for documents whose `field` holds one of the member's tenants, or only those where they hold at least
 * `role`. Returns `false`, never an empty `in`, when there are none, so FrogBot search and every adapter fail closed.
 * Super users get no special treatment: wrap it in `superUserOr`, or declare the collection in `collections`.
 *
 * @example
 * access: { read: inTenants('workspace'), update: inTenants('workspace', { role: 'admin' }) }
 */
export function inTenants(
  field: string,
  { role = 'viewer' }: { role?: TenantRole } = {},
): (args: { req: FrogBotRequest }) => Promise<Where | false> {
  return async ({ req }) => {
    if (memberID(req) === undefined) return false;

    const ids = idsAt(await myTenants(req), role);

    return ids.length === 0 ? false : { [field]: { in: ids } };
  };
}

/**
 * The access, or a `Where` no document matches when it returns `false` for a signed-in member: a member with no
 * tenants yet lists none instead of getting a 403, and the admin still offers them the collection.
 */
export function orNothing(
  access: (args: { req: FrogBotRequest }) => Promise<Where | false>,
): (args: { req: FrogBotRequest }) => Promise<Where | false> {
  return async (args) => {
    const result = await access(args);

    return result === false && memberID(args.req) !== undefined
      ? { id: { exists: false } }
      : result;
  };
}

type ScopedAccess<TArgs extends { req: FrogBotRequest }> = (
  args: TArgs,
) => boolean | Where | Promise<boolean | Where>;

/**
 * The access, or `true` for the plugin's super users.
 *
 * @example
 * read: superUserOr(inTenants('team'))
 */
export function superUserOr<TArgs extends { req: FrogBotRequest }>(
  access: ScopedAccess<TArgs>,
): (args: TArgs) => Promise<boolean | Where> {
  return async (args) => (await isTenancySuperUser(args.req)) || access(args);
}
