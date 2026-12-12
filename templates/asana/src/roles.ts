import { allow, getRoles, ownRows, rolesPlugin } from '@frogbotai/plugin-roles';
import type {
  AccessArgs,
  CollectionBeforeChangeHook,
  CollectionConfig,
  Where,
} from 'frogbot';

/**
 * Who can do what. Everyone signed in reads projects and tasks.
 *
 * - `admin`: everything in projects, tasks and the audit log, and the only role that adds,
 *   removes or re-roles users.
 * - `manager`: creates, edits and deletes projects and tasks, and reads the audit log.
 * - `member`: creates tasks, which are assigned to them, edits only tasks assigned to them.
 *   Only admins and managers reassign a task. Deletes no projects or tasks.
 *
 * Files follow Drive for everyone, admins included: each person owns what they upload, can
 * delete it, and shares it, or a folder, with a person, a role such as `manager`, or everyone.
 * A new upload is shared with everyone signed in to view; nobody changes or deletes another
 * person's file unless it was shared with them to edit.
 *
 * New users are members. The first user, who signs up on an empty app, is an admin.
 */
export const roles = rolesPlugin({
  roles: ['admin', 'manager', 'member'],
  defaultRole: 'member',
  rolesFieldAccess: { create: allow('admin'), update: allow('admin') },
});

/** Access for a record a member owns through the `own` relationship to users. */
export function recordAccess(own: string): CollectionConfig['access'] {
  return {
    read: allow('admin', 'manager', 'member'),
    create: allow('admin', 'manager', { role: 'member', own }),
    update: allow('admin', 'manager', ownLive(own)),
    delete: allow('admin', 'manager'),
  };
}

/**
 * A member's own records, for update. When the data has a `deletedAt` key, as a restore, a form
 * save or a trashed record's own permissions do, only their records outside the trash match, so
 * restoring needs the delete roles and a trashed record is read-only to them.
 */
function ownLive(own: string) {
  return async ({ data, req }: AccessArgs): Promise<boolean | Where> => {
    if (!(await getRoles(req)).includes('member')) return false;

    const rows = ownRows(req, own);
    const trash =
      typeof data === 'object' && data !== null && 'deletedAt' in data;

    return rows && trash
      ? { and: [rows, { deletedAt: { exists: false } }] }
      : rows;
  };
}

/** Access for projects: everyone reads them, managers run them. */
export const managedAccess: CollectionConfig['access'] = {
  read: allow('admin', 'manager', 'member'),
  create: allow('admin', 'manager'),
  update: allow('admin', 'manager'),
  delete: allow('admin', 'manager'),
};

/** Field access for `owner` and `assignee`: only admins and managers hand a record to someone else. */
export const reassignAccess = { update: allow('admin', 'manager') };

/** Only admins and managers read the audit log. Nobody edits it. */
export const auditLogAccess: CollectionConfig['access'] = {
  read: allow('admin', 'manager'),
};

/** AI limits on users: only admins set a budget or a model list, so nobody lifts their own. */
export const aiLimitAccess = { create: allow('admin'), update: allow('admin') };

/** Users see each other and edit their own profile; only admins add or remove them. */
export const userAccess: CollectionConfig['access'] = {
  read: allow('admin', 'manager', 'member'),
  create: allow('admin'),
  update: allow(
    'admin',
    { role: 'manager', own: 'id' },
    { role: 'member', own: 'id' },
  ),
  delete: allow('admin'),
};

/** Makes the first user an admin, so the person who sets up the app can manage it. */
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
