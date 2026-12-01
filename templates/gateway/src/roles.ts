import { allow, hasRole, rolesPlugin } from '@frogbotai/plugin-roles';
import type {
  Access,
  CollectionBeforeChangeHook,
  CollectionConfig,
  FrogBotRequest,
} from 'frogbot';

/**
 * Who can do what.
 *
 * - `admin`: adds, removes and re-roles people, sets each person's models and monthly budget,
 *   sees everyone's API keys and usage, and revokes any key.
 * - `user`: uses the gateway with their own API keys and chats, and sees only their own account,
 *   keys and usage.
 *
 * New people are users. The first person, who signs up on an empty app, is an admin.
 */
export const roles = rolesPlugin({
  roles: ['admin', 'user'],
  defaultRole: 'user',
  rolesFieldAccess: { create: allow('admin'), update: allow('admin') },
});

/** People: admins manage everyone; a user reads and edits only their own account. */
export const userAccess: CollectionConfig['access'] = {
  read: allow('admin', { role: 'user', own: 'id' }),
  create: allow('admin'),
  update: allow('admin', { role: 'user', own: 'id' }),
  delete: allow('admin'),
};

/** Models and monthly budget on a person: only admins set them, so nobody lifts their own. */
export const aiLimitAccess = { create: allow('admin'), update: allow('admin') };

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
