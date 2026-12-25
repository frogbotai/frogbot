import { is, type SQL, sql } from 'drizzle-orm';
import { PgDatabase } from 'drizzle-orm/pg-core';
import type { CollectionBeforeOperationHook, PayloadRequest, Where } from 'payload';
import { appendVersionToQueryKey } from 'payload';

import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import { getErrorCode } from '../search/drizzle/postgres/getErrorCode.js';
import type { FrogBotRequest } from '../types/request.js';
import { getDatabase, sessionDatabase } from './compareAndSet.js';
import { isDrizzleAdapter } from './guards.js';

/** How long a save waits for another save's lock on the same document before it gives up. */
export const LOCK_WAIT = '5s';

const LOCK_TIMEOUT = '55P03';

export type LockDocumentsProps = {
  req: FrogBotRequest | PayloadRequest;
  collection: string;
  ids: DocID[];
  /** Ordinary saves share the lock; a guarded update takes it alone. */
  shared: boolean;
};

/**
 * On Postgres, takes transaction-scoped advisory locks on documents. Shared holders never wait on
 * each other; an exclusive holder waits for every shared one and blocks new ones until its
 * transaction ends. A wait lasts at most `LOCK_WAIT`, then throws `doc.conflict`, so a save that
 * waits on itself through a hook ends instead of hanging. Without a transaction, the call only
 * waits for an exclusive holder to finish. Other databases need none: SQLite's transaction holds
 * the database's write lock, and a MongoDB transaction that writes a document another one changed
 * since it began fails with a write conflict.
 */
export async function lockDocuments({
  req,
  collection,
  ids,
  shared,
}: LockDocumentsProps): Promise<void> {
  const database = getDatabase(req);

  if (!isDrizzleAdapter(database) || ids.length === 0) return;

  const db = await sessionDatabase(database, req);

  if (!is(db, PgDatabase)) return;

  const keys = [...new Set(ids.map((id) => `frogbot:${collection}:${String(id)}`))].sort();
  const lock = sql.raw(shared ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock');
  const tryLock = sql.raw(
    shared ? 'pg_try_advisory_xact_lock_shared' : 'pg_try_advisory_xact_lock',
  );

  const each = (where: SQL) =>
    sql`select key from jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb) as key where ${where}`;

  try {
    if (!(await req.transactionID)) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`set local lock_timeout = '${sql.raw(LOCK_WAIT)}'`);
        await tx.execute(each(sql`${lock}(hashtextextended(key, 0)) is not null`));
      });

      return;
    }

    const { rows } = await db.execute<{ key: string }>(
      each(sql`not ${tryLock}(hashtextextended(key, 0))`),
    );

    if (rows.length === 0) return;

    const waiting = JSON.stringify(rows.map((row) => row.key));
    const { rows: settings } = await db.execute<{ value: string }>(
      sql`select current_setting('lock_timeout') as value`,
    );

    const unbounded = settings[0]?.value === '0';

    if (unbounded) await db.execute(sql`select set_config('lock_timeout', ${LOCK_WAIT}, true)`);

    await db.execute(
      sql`select ${lock}(hashtextextended(key, 0)) from jsonb_array_elements_text(${waiting}::jsonb) as key`,
    );

    if (unbounded) await db.execute(sql`select set_config('lock_timeout', '0', true)`);
  } catch (error) {
    if (getErrorCode(error) !== LOCK_TIMEOUT) throw error;

    throw frogbotError('doc.conflict', {
      detail: `Another save held this '${collection}' document for more than ${LOCK_WAIT}.`,
      cause: error,
    });
  }
}

/**
 * On Postgres, every update and delete takes its documents' shared lock before it reads, so it
 * waits for a guarded update between that update's check and its write. Without it, a save that
 * read first would finish second: a delete or a `where` update would land unseen, and a draft save
 * would get an earlier timestamp, so Payload would order its draft before the guarded one.
 */
export const lockSave: CollectionBeforeOperationHook = async ({
  args,
  collection,
  operation,
  req,
}) => {
  if (operation !== 'update' && operation !== 'delete') return args;
  if (req.payload.db.name !== 'postgres' || !args) return args;

  const id: unknown = 'id' in args ? args.id : undefined;
  const ids =
    typeof id === 'string' || typeof id === 'number'
      ? [id]
      : 'where' in args && args.where
        ? await matching({ req, collection: collection.slug, where: args.where })
        : [];

  await lockDocuments({ req, collection: collection.slug, ids, shared: true });

  return args;
};

async function matching({
  req,
  collection,
  where,
}: {
  req: PayloadRequest;
  collection: string;
  where: Where;
}): Promise<DocID[]> {
  const { db } = req.payload;
  const drafts = Boolean(req.payload.collections[collection]?.config.versions?.drafts);
  const { docs } = await db.find({
    collection,
    where,
    req,
    limit: 0,
    pagination: false,
    select: { id: true },
  });

  const latest = drafts
    ? await db.queryDrafts({
        collection,
        where: appendVersionToQueryKey(where),
        req,
        limit: 0,
        pagination: false,
      })
    : { docs: [] };

  return [...docs, ...latest.docs].map((doc: { id: DocID }) => doc.id);
}
