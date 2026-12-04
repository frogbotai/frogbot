import type {
  CollectionBeforeSignInHook,
  CollectionConfig,
  Field,
  FieldAccess,
  FrogBotRequest,
  SignInClaims,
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
 * replaces the user's roles with the result; other methods leave them alone.
 */
export type RolesFromClaims = Record<string, RolesFromClaim>;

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

function syncHook(
  collectionSlug: string,
  fromClaims: RolesFromClaims,
  roleSlugs: readonly string[],
): CollectionBeforeSignInHook {
  return async ({ method, claims, user, req }) => {
    if (!Object.hasOwn(fromClaims, method)) return;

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
    if (
      user[syncedByField] === method &&
      current.length === roles.length &&
      roles.every((role) => current.includes(role))
    ) {
      return;
    }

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

function lockedUpdate(fromClaims: RolesFromClaims, update: FieldAccess | undefined): FieldAccess {
  return async (args) => {
    const syncedBy = (args.doc as Record<string, unknown> | undefined)?.[syncedByField];
    if (typeof syncedBy === 'string' && Object.hasOwn(fromClaims, syncedBy)) return false;

    return update ? update(args) : true;
  };
}

/**
 * Adds role sync to the auth collection: a `beforeSignIn` hook that runs before every other one,
 * a read-only `rolesSyncedBy` field naming the method that last wrote the roles, and a lock on
 * `roles` for users that method manages.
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
  const managedBy = (slug: unknown) =>
    typeof slug === 'string' && Object.hasOwn(fromClaims, slug) ? labels.get(slug) : undefined;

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
      beforeSignIn: [
        syncHook(collection.slug, fromClaims, roleSlugs),
        ...(collection.hooks?.beforeSignIn ?? []),
      ],
    },
  };
}
