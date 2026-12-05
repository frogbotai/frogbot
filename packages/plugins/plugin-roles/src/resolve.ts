import { AsyncLocalStorage } from 'node:async_hooks';

import type { FrogBotConfig, FrogBotRequest } from 'frogbot';

import type { RoleResolver, RoleSlug } from './types.js';

const configuredResolver = Symbol('frogbot.roleResolver');

type Configured = { resolver: RoleResolver; roles: ReadonlySet<string> };

type CustomWithResolver = {
  [configuredResolver]?: Configured;
};

type Entry = {
  promise: Promise<readonly RoleSlug[]>;
  settled?: readonly RoleSlug[];
  failed?: { error: unknown };
  async?: true;
};

const cache = new WeakMap<object, Map<object, Entry>>();

const resolving = new AsyncLocalStorage<ReadonlySet<Entry>>();

export const defaultRoleResolver: RoleResolver = (req) => {
  const roles = (req.user as { roles?: unknown } | null)?.roles;

  return Array.isArray(roles)
    ? roles.filter((role): role is RoleSlug => typeof role === 'string')
    : [];
};

export function withRoleResolver(
  custom: FrogBotConfig['custom'],
  resolver: RoleResolver,
  roles: ReadonlySet<string>,
): NonNullable<FrogBotConfig['custom']> {
  return { ...custom, [configuredResolver]: { resolver, roles } };
}

function configuredForRequest(req: FrogBotRequest): Configured | undefined {
  return (req.frogbot?.config?.custom as CustomWithResolver | undefined)?.[configuredResolver];
}

export function resolverForRequest(req: FrogBotRequest): RoleResolver {
  return configuredForRequest(req)?.resolver ?? defaultRoleResolver;
}

/** The roles listed in `rolesPlugin()` for the request's config, or `undefined` without the plugin. */
export function listedRolesForRequest(req: FrogBotRequest): ReadonlySet<string> | undefined {
  return configuredForRequest(req)?.roles;
}

function normalize(roles: unknown, listed: ReadonlySet<string> | undefined): readonly RoleSlug[] {
  if (!Array.isArray(roles)) return Object.freeze([]);

  return Object.freeze(
    roles.filter(
      (role): role is RoleSlug => typeof role === 'string' && (!listed || listed.has(role)),
    ),
  );
}

function run(req: FrogBotRequest, resolver: RoleResolver, entry: Entry, drop: () => void): void {
  const listed = listedRolesForRequest(req);
  let result: ReturnType<RoleResolver>;
  try {
    result = resolver(req);
  } catch (error) {
    entry.failed = { error };
    entry.promise = Promise.reject(error instanceof Error ? error : new Error(String(error)));
    entry.promise.catch(() => undefined);
    drop();

    return;
  }

  if (typeof (result as { then?: unknown } | undefined)?.then !== 'function') {
    entry.settled = normalize(result, listed);
    entry.promise = Promise.resolve(entry.settled);

    return;
  }

  entry.async = true;

  entry.promise = Promise.resolve(result).then(
    (roles) => {
      entry.settled = normalize(roles, listed);

      return entry.settled;
    },
    (error: unknown) => {
      entry.failed = { error };
      drop();
      throw error;
    },
  );

  entry.promise.catch(() => undefined);
}

function reentered(req: FrogBotRequest): Error {
  const error = new Error(
    'plugin-roles: resolveRoles waited on its own result. Read with overrideAccess: true, and keep getRoles() out of hooks on the collections it reads.',
  );

  req.frogbot?.logger?.error({ err: error }, error.message);

  return error;
}

function entryFor(req: FrogBotRequest, resolver: RoleResolver): Entry | undefined {
  const user = req.user;
  if (!user) return undefined;
  let entries = cache.get(user);
  if (!entries) {
    entries = new Map();
    cache.set(user, entries);
  }

  const configured = configuredForRequest(req);
  const key: object = configured?.resolver === resolver ? configured : resolver;
  const cached = entries.get(key);
  if (cached) {
    if (!cached.settled && !cached.failed && resolving.getStore()?.has(cached)) {
      throw reentered(req);
    }

    return cached;
  }

  const owner = entries;
  const entry: Entry = { promise: Promise.resolve([]) };
  const drop = () => {
    if (owner.get(key) === entry) owner.delete(key);
  };

  owner.set(key, entry);
  resolving.run(new Set(resolving.getStore()).add(entry), () => run(req, resolver, entry, drop));

  return entry;
}

/** The user's roles, filtered to the listed slugs and frozen. Rejects when the resolver fails. */
export async function resolveRequestRoles(
  req: FrogBotRequest,
  resolver = resolverForRequest(req),
): Promise<readonly RoleSlug[]> {
  return (await entryFor(req, resolver)?.promise) ?? Object.freeze([]);
}

/** The roles of a sync resolver. Throws for an async resolver, whatever has settled. */
export function settledRequestRoles(
  req: FrogBotRequest,
  resolver = resolverForRequest(req),
): readonly RoleSlug[] {
  const entry = entryFor(req, resolver);
  if (!entry) return Object.freeze([]);
  if (entry.async) throw new Error('plugin-roles: this resolver is async; use getRoles()');
  if (entry.failed) throw entry.failed.error;

  return entry.settled ?? Object.freeze([]);
}
