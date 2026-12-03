import type { FrogBotConfig, FrogBotRequest } from 'frogbot';

import type { RoleResolver, RoleSlug } from './types.js';

const configuredResolver = Symbol('frogbot.roleResolver');

type Configured = { resolver: RoleResolver; roles: ReadonlySet<string> };

type CustomWithResolver = {
  [configuredResolver]?: Configured;
};

type Entry = {
  promise: Promise<RoleSlug[]>;
  settled?: RoleSlug[];
  failed?: { error: unknown };
};

const cache = new WeakMap<object, Map<RoleResolver, Entry>>();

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

function run(req: FrogBotRequest, resolver: RoleResolver): Entry {
  let result: RoleSlug[] | Promise<RoleSlug[]>;
  try {
    result = resolver(req);
  } catch (error) {
    const promise = Promise.reject<RoleSlug[]>(
      error instanceof Error ? error : new Error(String(error)),
    );

    promise.catch(() => undefined);

    return { promise, failed: { error } };
  }

  if (typeof (result as { then?: unknown } | undefined)?.then !== 'function') {
    const settled = Array.isArray(result) ? result : [];

    return { promise: Promise.resolve(settled), settled };
  }

  const entry: Entry = { promise: Promise.resolve(result) };

  entry.promise = entry.promise.then(
    (roles) => {
      entry.settled = Array.isArray(roles) ? roles : [];

      return entry.settled;
    },
    (error: unknown) => {
      entry.failed = { error };
      throw error;
    },
  );

  entry.promise.catch(() => undefined);

  return entry;
}

function entryFor(req: FrogBotRequest, resolver: RoleResolver): Entry | undefined {
  const user = req.user;
  if (!user) return undefined;
  let entries = cache.get(user);
  if (!entries) {
    entries = new Map();
    cache.set(user, entries);
  }

  const cached = entries.get(resolver);
  if (cached) return cached;

  const entry = run(req, resolver);
  entries.set(resolver, entry);

  return entry;
}

export async function resolveRequestRoles(
  req: FrogBotRequest,
  resolver = resolverForRequest(req),
): Promise<RoleSlug[]> {
  return (await entryFor(req, resolver)?.promise) ?? [];
}

export function settledRequestRoles(
  req: FrogBotRequest,
  resolver = resolverForRequest(req),
): RoleSlug[] {
  const entry = entryFor(req, resolver);
  if (!entry) return [];
  if (entry.failed) throw entry.failed.error;
  if (!entry.settled) throw new Error('plugin-roles: this resolver is async; use getRoles()');

  return entry.settled;
}
