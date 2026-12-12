import type { AccessArgs, FieldAccess, FrogBotRequest, GeneratedTypes } from 'frogbot';
import type { Where } from 'payload';

import type { RolesFromClaims } from './fromClaims.js';

/** Union of the configured role slugs, typed by `frogbot generate:types`; `string` without generated types. */
export type RoleSlug = GeneratedTypes extends { roles: infer R extends string } ? R : string;

export type RoleEntry =
  | string
  | {
      slug: string;
      label?: string;
    };

/** Returns the request user's roles; may be async, and runs at most once per user object. */
export type RoleResolver = (
  req: FrogBotRequest,
) => readonly RoleSlug[] | Promise<readonly RoleSlug[]>;

export type RolesFieldAccess = {
  create?: FieldAccess;
  read?: FieldAccess;
  update?: FieldAccess;
};

export type RolesPluginOptions = {
  roles?: readonly RoleEntry[];
  defaultRole?: string;
  resolveRoles?: RoleResolver;
  rolesFieldAccess?: RolesFieldAccess;
  /**
   * Role mappings keyed by sign-in method slug, such as
   * `{ okta: ({ claims }) => (claims.groups?.includes('app-admins') ? ['admin'] : []) }`. Each
   * sign-in through a listed method replaces the user's roles, and those roles turn read-only.
   */
  fromClaims?: RolesFromClaims;
};

export type RoleClause = RoleSlug;

export type OwnClause = {
  role: RoleSlug;
  own: string;
};

export type RoleAccessArgs = Omit<AccessArgs, 'slug'> & Partial<Pick<AccessArgs, 'slug'>>;

export type ClauseFunction<
  TArgs extends RoleAccessArgs = RoleAccessArgs,
  TResult extends boolean | Where = boolean | Where,
> = (args: TArgs) => TResult | Promise<TResult>;

export type Clause<TArgs extends RoleAccessArgs = RoleAccessArgs> =
  RoleClause | OwnClause | ClauseFunction<TArgs>;

export type BooleanClause<TArgs extends RoleAccessArgs = RoleAccessArgs> =
  RoleClause | ClauseFunction<TArgs, boolean>;

export type NormalizedRole = {
  slug: string;
  label?: string;
};

export function normalizeRoles(entries: readonly RoleEntry[]): NormalizedRole[] {
  const roles = entries.map((entry) => (typeof entry === 'string' ? { slug: entry } : entry));
  const duplicate = roles.find(
    (role, index) => roles.findIndex(({ slug }) => slug === role.slug) !== index,
  );

  if (duplicate) throw new Error(`[plugin-roles] Duplicate role slug '${duplicate.slug}'.`);

  return roles;
}
