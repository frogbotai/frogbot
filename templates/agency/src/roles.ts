import { allow, rolesPlugin } from '@frogbotai/plugin-roles';
import type { CollectionBeforeChangeHook, CollectionConfig } from 'frogbot';

/**
 * Who can do what in the studio.
 *
 * - `admin`: everything, and the only role that adds, removes or re-roles users.
 * - `manager`: every record, including deals and invoices, and the audit log.
 * - `member`: reads and edits the work (projects, tasks, meetings, updates), clients, contacts and
 *   playbooks, and logs time. Edits only their own time entries. Never sees deals or invoices, so
 *   neither shows in their sidebar. Deletes nothing but their own time.
 *
 * Files follow Drive for everyone, admins included: each person owns what they upload and shares it.
 *
 * New users are members. The first user, who signs up on an empty app, is an admin.
 */
export const roles = rolesPlugin({
  roles: ['admin', 'manager', 'member'],
  defaultRole: 'member',
  rolesFieldAccess: { create: allow('admin'), update: allow('admin') },
});

/** Work, clients and playbooks: everyone reads and edits, managers delete. */
export const teamAccess: CollectionConfig['access'] = {
  read: allow('admin', 'manager', 'member'),
  create: allow('admin', 'manager', 'member'),
  update: allow('admin', 'manager', 'member'),
  delete: allow('admin', 'manager'),
};

/** Whether a user is an admin or a manager, so reads every record, deals and invoices included. */
export function isManager(user: object | null | undefined): boolean {
  const roles: unknown = user && 'roles' in user ? user.roles : [];

  return (
    Array.isArray(roles) &&
    roles.some((role) => role === 'admin' || role === 'manager')
  );
}

/** The collections only admins and managers read. */
export const MONEY_COLLECTIONS = ['deals', 'invoices'];

/** Deals and invoices: admins and managers only. */
export const moneyAccess: CollectionConfig['access'] = {
  read: allow('admin', 'manager'),
  create: allow('admin', 'manager'),
  update: allow('admin', 'manager'),
  delete: allow('admin', 'manager'),
};

/** Time: everyone reads every entry, so project totals add up; a member writes only their own. */
export const timeAccess: CollectionConfig['access'] = {
  read: allow('admin', 'manager', 'member'),
  create: allow('admin', 'manager', { role: 'member', own: 'person' }),
  update: allow('admin', 'manager', { role: 'member', own: 'person' }),
  delete: allow('admin', 'manager', { role: 'member', own: 'person' }),
};

/** Logos and covers: everyone reads and adds them, managers change them. */
export const mediaAccess: CollectionConfig['access'] = {
  read: allow('admin', 'manager', 'member'),
  create: allow('admin', 'manager', 'member'),
  update: allow('admin', 'manager'),
  delete: allow('admin', 'manager'),
};

/** Field access for a time entry's `person`: only admins and managers set it. */
export const managerFieldAccess = {
  create: allow('admin', 'manager'),
  update: allow('admin', 'manager'),
};

/** Field access for money on records members read, such as a client's hourly rate. */
export const moneyFieldAccess = {
  read: allow('admin', 'manager'),
  create: allow('admin', 'manager'),
  update: allow('admin', 'manager'),
};

/** Field access for a time entry's `invoice`: only admins and managers see or set it. */
export const invoiceFieldAccess = {
  ...managerFieldAccess,
  read: allow('admin', 'manager'),
};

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
