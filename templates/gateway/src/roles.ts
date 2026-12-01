import {
  allow,
  hasRole,
  rolesPlugin,
  viaApiKey,
} from '@frogbotai/plugin-roles';
import type {
  Access,
  CollectionBeforeChangeHook,
  CollectionBeforeDeleteHook,
  CollectionConfig,
  FrogBotRequest,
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
 * Accounts change only from a signed-in session, never with an API key, admins' keys included.
 * A key signs in as its owner, so otherwise a capped or leaked key could reset its owner's password
 * and mint a key without limits.
 */
export const roles = rolesPlugin({
  roles: ['admin', 'user'],
  defaultRole: 'user',
  rolesFieldAccess: { create: adminSession, update: adminSession },
});

/** An admin signed in with a session, not an API key. */
function adminSession({ req }: { req: FrogBotRequest }): boolean {
  return hasRole(req, 'admin') && !viaApiKey(req);
}

/** People: admins manage everyone; a user reads and edits only their own account. */
export const userAccess: CollectionConfig['access'] = {
  read: allow('admin', { role: 'user', own: 'id' }),
  create: adminSession,
  update: ({ req }) => {
    if (viaApiKey(req) || !req.user) return false;
    if (hasRole(req, 'admin')) return true;

    return hasRole(req, 'user') ? { id: { equals: req.user.id } } : false;
  },
  delete: adminSession,
};

/** Models and monthly budget on a person: only admins set them, so nobody lifts their own. */
export const aiLimitAccess = { create: adminSession, update: adminSession };

/** API keys: admins see every key; a user sees only their own. Edits stay with each key's owner. */
export const apiKeyAccess: CollectionConfig['access'] = {
  read: allow('admin', { role: 'user', own: 'owner' }),
};

/** Lets admins revoke or rotate anyone's key, for example when someone leaves. */
export const canRevokeAnyKey = (req: FrogBotRequest) => hasRole(req, 'admin');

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

async function isLastAdmin(req: FrogBotRequest, id: number | string) {
  const { totalDocs } = await req.frogbot.count({
    collection: 'users',
    overrideAccess: true,
    req,
    where: {
      and: [{ roles: { equals: 'admin' } }, { id: { not_equals: id } }],
    },
  });

  return totalDocs === 0;
}

/**
 * Refuses to take the admin role from the only admin, so nobody locks the app out of its last one.
 * Scripts that run without a signed-in person, such as a reset, can still do it.
 */
export const keepAnAdmin: CollectionBeforeChangeHook = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const wasAdmin = (originalDoc?.roles as string[] | undefined)?.includes(
    'admin',
  );

  const staysAdmin = (data.roles as string[] | undefined)?.includes('admin');

  if (
    req.user &&
    operation === 'update' &&
    wasAdmin &&
    data.roles !== undefined &&
    !staysAdmin &&
    (await isLastAdmin(req, originalDoc.id))
  ) {
    throw lastAdmin;
  }

  return data;
};

/** Refuses to let a person delete the only admin. */
export const keepAnAdminOnDelete: CollectionBeforeDeleteHook = async ({
  id,
  req,
}) => {
  if (!req.user) return;

  const user = await req.frogbot.findByID({
    collection: 'users',
    depth: 0,
    id,
    overrideAccess: true,
    req,
  });

  if (user.roles?.includes('admin') && (await isLastAdmin(req, id))) {
    throw lastAdmin;
  }
};
