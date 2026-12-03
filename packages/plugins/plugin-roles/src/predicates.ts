import type { FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { resolveRequestRoles, settledRequestRoles } from './resolve.js';
import type { RoleSlug } from './types.js';

export function isLoggedIn(req: FrogBotRequest): boolean {
  return Boolean(req.user);
}

/** Resolves the request user's roles once per user object; `[]` without a user. Works with any resolver. */
export function getRoles(req: FrogBotRequest): Promise<RoleSlug[]> {
  return resolveRequestRoles(req);
}

/** The request user's roles, synchronously. Throws while an async resolver has not settled; use `getRoles`. */
export function rolesOf(req: FrogBotRequest): RoleSlug[] {
  return settledRequestRoles(req);
}

/** Whether the user has any of `roles`. Throws while an async resolver has not settled; use `getRoles`. */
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
