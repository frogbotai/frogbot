import type { FrogBotRequest, Where } from 'frogbot';
import { APIError } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

import {
  forgetTenants,
  isTenancySuperUser,
  limitedTenant,
  memberID,
  relationID,
  tenancyOptions,
} from '../access.js';
import type { TenancyResolvedOptions } from '../types.js';
import { tenantNoun } from './utilities.js';

const isWriteConflict = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === 112 ||
  (error as { hasErrorLabel?: (label: string) => boolean } | null)?.hasErrorLabel?.(
    'TransientTransactionError',
  ) === true;

const trusted = Symbol('plugin-tenancy.trusted');

/** The `req.context` key `handOverTenant` sets while it swaps the two rows, the one change that moves `owner`. */
export const handingOver = 'pluginTenancyHandingOver';

/** The `req.context` key `deleteTenant` sets while it deletes a tenant's members, its Owner row included. */
export const deletingTenant = 'pluginTenancyDeletingTenant';

/** The `req.context` key that names a new tenant's Owner when the request has no signed-in member, such as at sign-in. */
export const newOwner = 'pluginTenancyNewOwner';

export function isFlagged(req: FrogBotRequest, key: string): boolean {
  return req.context[key] === trusted;
}

export async function withFlag<T>(
  req: FrogBotRequest,
  key: string,
  fn: () => Promise<T>,
): Promise<T> {
  const before = req.context[key];
  req.context[key] = trusted;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete req.context[key];
    else req.context[key] = before;
  }
}

/** The new tenant's Owner set by the plugin, or `undefined`. */
export function trustedNewOwner(req: FrogBotRequest): { id: unknown; email: unknown } | undefined {
  const value = req.context[newOwner] as
    { token?: unknown; id?: unknown; email?: unknown } | undefined;

  return value?.token === trusted ? { id: value.id, email: value.email } : undefined;
}

export function setNewOwner(req: FrogBotRequest, user: { id: unknown; email: unknown }): void {
  req.context[newOwner] = { token: trusted, id: user.id, email: user.email };
}

export function clearNewOwner(req: FrogBotRequest): void {
  delete req.context[newOwner];
}

export const ownerMessages = {
  onlyByHandover: (noun: string, handover?: string) =>
    `Nobody is made the Owner of a ${noun} by an invite or a role change. The Owner hands it over ${handover ? `with ${handover}` : 'instead'}.`,
  lastMember: (noun: string) =>
    `Nobody else here has signed in to take it over. Delete the ${noun} instead of leaving it.`,
  handOverFirst: (noun: string) =>
    `The Owner stays in the ${noun} until they hand it over to another member.`,
  ownerOnly: (noun: string) => `Only the ${noun}'s Owner can change or remove the Owner.`,
  exactlyOne: (noun: string) => `A ${noun} has exactly one Owner.`,
  busy: (noun: string) => `Someone else is changing this ${noun} right now. Try again.`,
  ownsTenants: (noun: string) =>
    `This user owns a ${noun}. Hand it over to another member, or delete it, before deleting the user.`,
};

const ownTransactions = new Set<unknown>();

/**
 * Writes to the tenant inside the request's transaction, so two changes to its members at once conflict instead of
 * each reading the other's rows from its snapshot. A conflict (MongoDB reports it; Postgres and SQLite block instead)
 * starts the transaction over only when the plugin opened it; otherwise it refuses with a 409 to try again, so a write
 * the caller made earlier in its own transaction is never dropped.
 */
export async function lockTenant(
  req: FrogBotRequest,
  tenant: unknown,
  tenantsSlug: string,
  noun = 'tenant',
): Promise<void> {
  const id = relationID(tenant);
  if (!id) return;

  for (let attempt = 1; ; attempt += 1) {
    const transaction = req.transactionID;
    if (!transaction) return;
    try {
      await req.frogbot.db.updateOne({
        collection: tenantsSlug,
        id,
        data: { updatedAt: new Date().toISOString() },
        returning: false,
        req: toPayloadRequest(req),
      });

      return;
    } catch (error) {
      if (!isWriteConflict(error)) throw error;
      if (attempt === 20 || !ownTransactions.has(transaction)) {
        throw new APIError(ownerMessages.busy(noun), 409, undefined, true);
      }

      ownTransactions.delete(transaction);
      await req.frogbot.db.rollbackTransaction(transaction);
      const restarted = await req.frogbot.db.beginTransaction();
      if (!restarted) throw error;
      req.transactionID = restarted;
      ownTransactions.add(restarted);
      await new Promise((resolve) => setTimeout(resolve, attempt * 10));
    }
  }
}

/** Throws unless the tenant has exactly one Owner who can sign in. */
export async function keepOneOwner(
  req: FrogBotRequest,
  tenant: unknown,
  { membersSlug, tenantField }: TenancyResolvedOptions,
  noun: string,
): Promise<void> {
  const owners: Where = {
    [tenantField]: { equals: relationID(tenant) },
    role: { equals: 'owner' },
    user: { exists: true },
  };

  const { totalDocs } = await req.frogbot.count({
    collection: membersSlug,
    where: owners,
    overrideAccess: true,
    req,
  });

  if (totalDocs !== 1) throw new APIError(ownerMessages.exactlyOne(noun), 409, undefined, true);
}

async function inTransaction<T>(req: FrogBotRequest, fn: () => Promise<T>): Promise<T> {
  if (req.transactionID) return fn();
  const db = req.frogbot.db;
  const started = await db.beginTransaction();
  if (!started) return fn();
  req.transactionID = started;
  ownTransactions.add(started);
  try {
    const result = await fn();
    await db.commitTransaction(req.transactionID);

    return result;
  } catch (error) {
    if (req.transactionID) await db.rollbackTransaction(req.transactionID);
    throw error;
  } finally {
    ownTransactions.delete(req.transactionID);
    delete req.transactionID;
  }
}

/**
 * Who asks for a tenant operation. `owner`: only the signed-in member who owns the tenant. `superUser`: only a user
 * the plugin's `isSuperUser` accepts. `system`: trusted server code such as a seed or a job, checked by nobody; never
 * pass it from a route that takes the caller's input.
 */
export type TenantActor = 'owner' | 'superUser' | 'system';

type Refusal = { done: false; status: 400 | 403 | 404; message: string };

async function refuseActor(
  req: FrogBotRequest,
  tenantID: string,
  by: TenantActor,
  ownerUser: unknown,
): Promise<Refusal | undefined> {
  if (by === 'system') return undefined;

  const only = await limitedTenant(req);
  if (only !== undefined && only !== tenantID) {
    return { done: false, status: 403, message: 'This request is limited to another tenant.' };
  }

  if (by === 'owner') {
    const me = memberID(req);
    if (me === undefined || relationID(ownerUser) !== String(me)) {
      return { done: false, status: 403, message: 'Only the Owner can do this.' };
    }

    return undefined;
  }

  if (by === 'superUser' && (await isTenancySuperUser(req))) return undefined;

  return { done: false, status: 403, message: 'Only a super user can do this.' };
}

async function membersOf(req: FrogBotRequest, tenantID: string, options: TenancyResolvedOptions) {
  const { docs } = await req.frogbot.find({
    collection: options.membersSlug,
    where: { [options.tenantField]: { equals: tenantID } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  });

  return docs.map((doc): Record<string, unknown> => ({ ...doc }));
}

export type HandOverResult = { done: true; from: string; to: string } | Refusal;

/**
 * Makes the member `to` the tenant's Owner and its Owner an admin, in one transaction under the tenant's lock, so of
 * two handovers at once one wins and the other is checked again against the new Owner. `by` names who asks; see
 * `TenantActor`. A request limited to one tenant can't hand over another.
 *
 * @example
 * const result = await handOverTenant(req, { tenant: workspace.id, to: memberID, by: 'owner' });
 */
export function handOverTenant(
  req: FrogBotRequest,
  { tenant, to, by }: { tenant: unknown; to: unknown; by: TenantActor },
): Promise<HandOverResult> {
  const options = tenancyOptions(req);
  const { membersSlug, tenantsSlug } = options;
  const noun = tenantNoun(options);
  const tenantID = relationID(tenant);
  const targetID = relationID(to);

  return inTransaction(req, async (): Promise<HandOverResult> => {
    if (!tenantID || !targetID) return { done: false, status: 404, message: 'Member not found.' };
    await lockTenant(req, tenantID, tenantsSlug, noun);

    const rows = await membersOf(req, tenantID, options);
    const owner = rows.find(({ role }) => role === 'owner');
    const target = rows.find(({ id }) => relationID(id) === targetID);

    const refused = await refuseActor(req, tenantID, by, owner?.user);
    if (refused) return refused;

    if (!target) return { done: false, status: 404, message: 'Member not found.' };
    if (target === owner) {
      return { done: false, status: 400, message: 'Choose another member to hand ownership to.' };
    }

    if (!relationID(target.user)) {
      return {
        done: false,
        status: 400,
        message: `${String(target.email)} hasn't signed in yet. Hand ownership to someone who has.`,
      };
    }

    await withFlag(req, handingOver, async () => {
      await req.frogbot.update({
        collection: membersSlug,
        id: targetID,
        data: { role: 'owner' },
        overrideAccess: true,
        req,
      });

      if (owner) {
        await req.frogbot.update({
          collection: membersSlug,
          id: relationID(owner.id)!,
          data: { role: 'admin' },
          overrideAccess: true,
          req,
        });
      }
    });

    await keepOneOwner(req, tenantID, options, noun);
    forgetTenants(req);

    return { done: true, from: relationID(owner?.id) ?? '', to: targetID };
  });
}

async function deleteAll(req: FrogBotRequest, collection: string, where: Where): Promise<void> {
  const result = (await req.frogbot.delete({ collection, where, overrideAccess: true, req })) as {
    errors?: { message?: string }[];
  };

  const [error] = result.errors ?? [];

  if (error) {
    throw new APIError(
      error.message ?? `Couldn't delete from ${collection}.`,
      500,
      undefined,
      true,
    );
  }
}

export type DeleteTenantResult = { done: true } | Refusal;

/**
 * Deletes the tenant with its members and every document of its tenant-scoped collections, in one transaction under
 * the tenant's lock. `by` names who asks; see `TenantActor`.
 *
 * @example
 * const result = await deleteTenant(req, { tenant: workspace.id, by: 'owner' });
 */
export function deleteTenant(
  req: FrogBotRequest,
  { tenant, by }: { tenant: unknown; by: TenantActor },
): Promise<DeleteTenantResult> {
  const options = tenancyOptions(req);
  const { membersSlug, tenantsSlug, tenantField } = options;
  const noun = tenantNoun(options);
  const tenantID = relationID(tenant);

  return inTransaction(req, async (): Promise<DeleteTenantResult> => {
    if (!tenantID) return { done: false, status: 404, message: 'Not found.' };

    const { totalDocs } = await req.frogbot.count({
      collection: tenantsSlug,
      where: { id: { equals: tenantID } },
      overrideAccess: true,
      req,
    });

    if (totalDocs === 0) return { done: false, status: 404, message: 'Not found.' };
    await lockTenant(req, tenantID, tenantsSlug, noun);

    const owner = (await membersOf(req, tenantID, options)).find(({ role }) => role === 'owner');
    const refused = await refuseActor(req, tenantID, by, owner?.user);
    if (refused) return refused;

    for (const [slug, field] of Object.entries(options.scopedCollections ?? {})) {
      await deleteAll(req, slug, { [field]: { equals: tenantID } });
    }

    await withFlag(req, deletingTenant, async () => {
      await deleteAll(req, membersSlug, { [tenantField]: { equals: tenantID } });

      await req.frogbot.delete({
        collection: tenantsSlug,
        id: tenantID,
        overrideAccess: true,
        req,
      });
    });

    forgetTenants(req);

    return { done: true };
  });
}
