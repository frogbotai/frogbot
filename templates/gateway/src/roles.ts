import {
  allow,
  hasRole,
  rolesPlugin,
  viaApiKey,
} from '@frogbotai/plugin-roles';
import type {
  Access,
  CollectionBeforeChangeHook,
  CollectionBeforeOperationHook,
  CollectionConfig,
  FrogBotRequest,
  Where,
} from 'frogbot';
import { APIError } from 'frogbot';

/**
 * Who can do what.
 *
 * - `admin`: adds, removes and re-roles people, sets each person's models and monthly budget,
 *   sees everyone's API keys and usage, and revokes any key.
 * - `user`: uses the gateway with their own API keys and chats, and sees only their own account,
 *   keys and usage.
 *
 * New people are users. The first person, who signs up on an empty app, is an admin, and the app
 * always keeps at least one admin.
 *
 * An API key acts as its owner, so a script or MCP client can do whatever that person can. The one
 * exception is sign-in details: a key can't change a password or email, so a leaked key can't take
 * over its owner's sign-in. An admin's key can still do anything an admin can, including adding
 * admins, so give admins' keys an expiry.
 */
export const roles = rolesPlugin({
  roles: ['admin', 'user'],
  defaultRole: 'user',
  rolesFieldAccess: { create: isAdmin, update: isAdmin },
});

function isAdmin({ req }: { req: FrogBotRequest }): boolean {
  return hasRole(req, 'admin');
}

/** People: admins manage everyone; a user reads and edits only their own account. */
export const userAccess: CollectionConfig['access'] = {
  read: allow('admin', { role: 'user', own: 'id' }),
  create: isAdmin,
  update: allow('admin', { role: 'user', own: 'id' }),
  delete: isAdmin,
};

/** Models and monthly budget on a person: only admins set them, so nobody lifts their own. */
export const aiLimitAccess = { create: isAdmin, update: isAdmin };

/** Refuses a password or email change made with an API key. Sign in to change them. */
export const keepSignInWithSession: CollectionBeforeChangeHook = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const changesEmail =
    typeof data.email === 'string' &&
    data.email.trim().toLowerCase() !== originalDoc?.email;

  if (
    operation === 'update' &&
    viaApiKey(req) &&
    (data.password || changesEmail)
  ) {
    throw new APIError(
      'Sign in to change a password or email. API keys cannot.',
      403,
      undefined,
      true,
    );
  }

  return data;
};

/** API keys: admins see every key; a user sees only their own. Edits stay with each key's owner. */
export const apiKeyAccess: CollectionConfig['access'] = {
  read: allow('admin', { role: 'user', own: 'owner' }),
};

/** Lets admins revoke anyone's key, for example when someone leaves. */
export const canRevokeAnyKey = (req: FrogBotRequest) => hasRole(req, 'admin');

/**
 * Keeps rotating with each key's owner. A rotate hands back a working key, so an admin who rotated
 * someone else's key could act and spend as them. Admins revoke instead.
 */
export const ownerRotatesOwnKeys: CollectionBeforeChangeHook = ({
  data,
  operation,
  req,
}) => {
  if (
    operation === 'create' &&
    req.context?.apiKeyRotatedFrom !== undefined &&
    data.owner !== req.user?.id
  ) {
    throw new APIError(
      "Only a key's owner can rotate it. Revoke it instead.",
      403,
      undefined,
      true,
    );
  }

  return data;
};

/**
 * Usage logs and reports: admins see every call; a user sees only their own. A plain function, not
 * `allow()`, because FrogBot adds the log's `user` field after the roles plugin checks `own` fields.
 */
export const usageAccess: Access = ({ req }) => {
  if (hasRole(req, 'admin')) return true;

  return req.user ? { user: { equals: req.user.id } } : false;
};

/** Makes the first person an admin, so whoever sets up the app can add the rest. */
export const firstUserIsAdmin: CollectionBeforeChangeHook = async ({
  data,
  operation,
  req,
}) => {
  if (operation !== 'create') return data;

  const { docs } = await req.frogbot.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    req,
  });

  return docs.length === 0 ? { ...data, roles: ['admin'] } : data;
};

const lastAdmin = new APIError(
  "This is the app's only admin. Make someone else an admin first.",
  400,
  undefined,
  true,
);

/**
 * Refuses a change that would leave the app without an admin: taking the admin role from, or
 * deleting, every remaining admin, one at a time or in a bulk edit. Scripts that run without a
 * signed-in person, such as a reset, can still do it.
 */
export const keepAnAdmin: CollectionBeforeOperationHook = async ({
  args,
  operation,
  req,
}) => {
  if (!req.user || (operation !== 'update' && operation !== 'delete')) {
    return args;
  }

  const roles =
    'data' in args ? (args.data as { roles?: string[] }).roles : undefined;

  if (
    operation === 'update' &&
    (roles === undefined || roles.includes('admin'))
  ) {
    return args;
  }

  const target: Where =
    'id' in args && args.id !== undefined
      ? { id: { equals: args.id } }
      : (args.where ?? {});

  const { docs } = await req.frogbot.find({
    collection: 'users',
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    select: {},
    where: { and: [target, { roles: { equals: 'admin' } }] },
  });

  if (!docs.length) return args;

  const { totalDocs } = await req.frogbot.count({
    collection: 'users',
    overrideAccess: true,
    req,
    where: {
      and: [
        { roles: { equals: 'admin' } },
        { id: { not_in: docs.map(({ id }) => id) } },
      ],
    },
  });

  if (totalDocs === 0) throw lastAdmin;

  return args;
};
