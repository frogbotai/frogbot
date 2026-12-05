import {
  type CollectionBeforeLoginHook,
  type CollectionBeforeSignInHook,
  type CollectionConfig,
  type Field,
  type FieldAccess,
  type FieldHook,
  frogbotError,
  type FrogBotRequest,
  type SignInClaims,
} from 'frogbot';
import { pieceInstanceDefinition } from 'frogbot/internal';
import type { TypeWithID } from 'payload';

import type { RoleSlug } from './types.js';

/** Maps a sign-in method's provider claims to the user's roles. */
export type RolesFromClaim = (args: {
  claims: SignInClaims;
  user: TypeWithID & Record<string, unknown>;
  req: FrogBotRequest;
}) => readonly RoleSlug[] | Promise<readonly RoleSlug[]>;

/**
 * Role mappings keyed by sign-in method slug, such as `okta`. A sign-in through a listed method
 * replaces the user's roles with the result. A sign-in through another method is refused for a
 * user a listed method manages, and leaves everyone else's roles alone.
 */
export type RolesFromClaims = Record<string, RolesFromClaim>;

/**
 * The slug of the method that last wrote a user's roles. It stays readable rather than `hidden`:
 * Payload builds the admin's document permissions from a read without hidden fields, so a hidden
 * field would leave the lock unseen there and show synced roles as editable.
 */
export const syncedByField = 'rolesSyncedBy';
export const managedByField = 'rolesManagedBy';

function methodLabels(collection: CollectionConfig, fromClaims: RolesFromClaims) {
  const methods =
    typeof collection.auth === 'object' && collection.auth ? (collection.auth.signIn ?? []) : [];

  const labels = new Map(
    methods.map((method) => [method.slug, pieceInstanceDefinition(method).label]),
  );

  for (const slug of Object.keys(fromClaims)) {
    if (!labels.has(slug)) {
      throw new Error(
        `[plugin-roles] fromClaims method '${slug}' is not a sign-in method of '${collection.slug}'.`,
      );
    }
  }

  return labels;
}

type Labels = Map<string, string>;

const managingMethod = (fromClaims: RolesFromClaims, syncedBy: unknown) =>
  typeof syncedBy === 'string' && Object.hasOwn(fromClaims, syncedBy) ? syncedBy : undefined;

function syncHook({
  collectionSlug,
  fromClaims,
  labels,
  roleSlugs,
}: {
  collectionSlug: string;
  fromClaims: RolesFromClaims;
  labels: Labels;
  roleSlugs: readonly string[];
}): CollectionBeforeSignInHook {
  return async ({ method, claims, user, req }) => {
    if (!Object.hasOwn(fromClaims, method)) {
      const manager = managingMethod(fromClaims, user[syncedByField]);
      if (manager === undefined) return;

      const label = labels.get(manager) ?? manager;

      req.frogbot.logger.warn(
        `[plugin-roles] Refused a ${method} sign-in for user ${String(user.id)}: ${label} manages their roles.`,
      );

      throw frogbotError('oauth.account', {
        detail: `This account's roles come from ${label}, so sign in with ${label}.`,
      });
    }

    if (Object.keys(claims).length === 0) {
      throw new Error(
        `[plugin-roles] fromClaims.${method} got no claims. List them on the sign-in method, such as claims: ['groups'].`,
      );
    }

    const result = await fromClaims[method]({ claims, user, req });
    if (!Array.isArray(result)) {
      throw new Error(`[plugin-roles] fromClaims.${method} must return a list of role slugs.`);
    }

    const unknown = result.find((role) => !roleSlugs.includes(role));
    if (unknown !== undefined) {
      throw new Error(
        `[plugin-roles] fromClaims.${method} returned '${String(unknown)}', which is not listed in rolesPlugin().`,
      );
    }

    const roles = roleSlugs.filter((role) => result.includes(role));
    const current = Array.isArray(user.roles) ? user.roles : [];
    if (user[syncedByField] === method && sameRoles(current, roles)) return;

    const data = { roles, [syncedByField]: method };

    await req.frogbot.update({
      collection: collectionSlug,
      id: user.id,
      data,
      overrideAccess: true,
      depth: 0,
      req,
    });

    Object.assign(user, data);
  };
}

/**
 * Refuses a session for a user a listed method manages unless that session comes from a listed
 * method's sign-in. A password login, a password reset that logs in, or a sign-in another plugin
 * resumes as `'password'` would otherwise keep roles the identity provider has since removed.
 */
function refuseUnsyncedLogin({
  fromClaims,
  labels,
}: {
  fromClaims: RolesFromClaims;
  labels: Labels;
}): CollectionBeforeLoginHook {
  return ({ req, user }) => {
    const manager = managingMethod(fromClaims, (user as Record<string, unknown>)[syncedByField]);
    if (manager === undefined) return;

    const method = req.context.signIn?.method;
    if (typeof method === 'string' && Object.hasOwn(fromClaims, method)) return;

    const label = labels.get(manager) ?? manager;

    req.frogbot.logger.warn(
      `[plugin-roles] Refused a ${method ?? 'password'} login for user ${String(user.id)}: ${label} manages their roles.`,
    );

    throw frogbotError('auth.forbidden', {
      detail: `This account's roles come from ${label}, so sign in with ${label}.`,
    });
  };
}

function sameRoles(a: readonly unknown[], b: readonly unknown[]) {
  const left = new Set(a);
  const right = new Set(b);

  return left.size === right.size && [...left].every((role) => right.has(role));
}

function lockedUpdate(fromClaims: RolesFromClaims, update: FieldAccess | undefined): FieldAccess {
  return async (args) => {
    const doc = args.doc as Record<string, unknown> | undefined;
    if (managingMethod(fromClaims, doc?.[syncedByField]) !== undefined) return false;

    return update ? update(args) : true;
  };
}

function refuseLockedChange({
  fromClaims,
  labels,
  rolesField,
}: {
  fromClaims: RolesFromClaims;
  labels: Labels;
  rolesField: string;
}): FieldHook {
  return ({ operation, overrideAccess, originalDoc, siblingData }) => {
    if (operation !== 'update' || overrideAccess) return;

    const stored = originalDoc as Record<string, unknown> | undefined;
    const manager = managingMethod(fromClaims, stored?.[syncedByField]);
    const next = (siblingData as Record<string, unknown> | undefined)?.[rolesField];
    if (manager === undefined || next === undefined) return;

    const current = Array.isArray(stored?.[rolesField]) ? (stored[rolesField] as unknown[]) : [];
    if (Array.isArray(next) && sameRoles(current, next)) return;

    throw frogbotError('auth.forbidden', {
      detail: `Roles for this user are managed by ${labels.get(manager) ?? manager}.`,
    });
  };
}

/**
 * Adds role sync to the auth collection: a `beforeSignIn` hook, a read-only `rolesSyncedBy` field
 * naming the method that last wrote the roles, a lock on `roles` for users that method manages,
 * which refuses changes made without `overrideAccess`, and a `beforeLogin` hook that refuses those
 * users any session but a listed method's sign-in. Both hooks are put first in their lists when
 * plugin-roles runs, so they run before the app's hooks and those of plugins that ran earlier.
 */
export function withRolesFromClaims({
  collection,
  fromClaims,
  roleSlugs,
  rolesField,
}: {
  collection: CollectionConfig;
  fromClaims: RolesFromClaims;
  roleSlugs: readonly string[];
  rolesField: string;
}): CollectionConfig {
  for (const name of [syncedByField, managedByField]) {
    if (collection.fields.some((field) => 'name' in field && field.name === name)) {
      throw new Error(`[plugin-roles] Auth field '${name}' is already in use.`);
    }
  }

  const labels = methodLabels(collection, fromClaims);
  const managedBy = (slug: unknown) => {
    const manager = managingMethod(fromClaims, slug);

    return manager === undefined ? undefined : labels.get(manager);
  };

  const readOnly = { create: () => false, update: () => false };
  const syncedBy: Field[] = [
    { name: syncedByField, type: 'text', access: readOnly, admin: { hidden: true } },
    {
      name: managedByField,
      type: 'text',
      label: 'Roles managed by',
      virtual: true,
      access: readOnly,
      admin: {
        position: 'sidebar',
        readOnly: true,
        condition: (data) => managedBy(data?.[syncedByField]) !== undefined,
      },
      hooks: {
        afterRead: [({ siblingData }) => managedBy(siblingData?.[syncedByField])],
      },
    },
  ];

  const fields = collection.fields.flatMap((field) =>
    'name' in field && field.name === rolesField
      ? [
          {
            ...field,
            hooks: {
              ...('hooks' in field ? field.hooks : {}),
              beforeValidate: [
                refuseLockedChange({ fromClaims, labels, rolesField }),
                ...(('hooks' in field ? field.hooks?.beforeValidate : undefined) ?? []),
              ],
            },
            access: {
              ...('access' in field ? field.access : {}),
              update: lockedUpdate(
                fromClaims,
                'access' in field ? field.access?.update : undefined,
              ),
            },
          } as Field,
          ...syncedBy,
        ]
      : [field],
  );

  return {
    ...collection,
    fields,
    hooks: {
      ...collection.hooks,
      beforeLogin: [
        refuseUnsyncedLogin({ fromClaims, labels }),
        ...(collection.hooks?.beforeLogin ?? []),
      ],
      beforeSignIn: [
        syncHook({ collectionSlug: collection.slug, fromClaims, labels, roleSlugs }),
        ...(collection.hooks?.beforeSignIn ?? []),
      ],
    },
  };
}
