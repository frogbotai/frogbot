import type { FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { resolveRequestRoles, settledRequestRoles } from './resolve.js';
import type { RoleSlug } from './types.js';

export function isLoggedIn(req: FrogBotRequest): boolean {
  return Boolean(req.user);
}

/**
 * Resolves the request user's roles once per user object: the listed slugs the resolver returned,
 * frozen; `[]` without a user. Works with any resolver, and rejects when the resolver fails.
 */
export function getRoles(req: FrogBotRequest): Promise<readonly RoleSlug[]> {
  return resolveRequestRoles(req);
}

/** The request user's roles, synchronously and frozen. Throws with an async resolver; use `getRoles`. */
export function rolesOf(req: FrogBotRequest): readonly RoleSlug[] {
  return settledRequestRoles(req);
}

/** Whether the user has any of `roles`. Throws with an async resolver; use `getRoles`. */
export function hasRole(req: FrogBotRequest, ...roles: RoleSlug[]): boolean {
  const assigned = rolesOf(req);

  return roles.some((role) => assigned.includes(role));
}

export function ownRows(req: FrogBotRequest, field: string): Where | false {
  if (!req.user) return false;

  return { [field]: { equals: req.user.id } };
}

export function viaApiKey(req: FrogBotRequest): boolean {
  return (req.user as { _strategy?: string } | null)?._strategy === 'api-key';
}
