import { buildQuery, type DrizzleAdapter } from '@payloadcms/drizzle';
import { is, type SQL, sql } from 'drizzle-orm';
import { PgDatabase } from 'drizzle-orm/pg-core';
import type { BaseSQLiteDatabase, SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { DatabaseAdapter, FlattenedField, PayloadRequest, Where } from 'payload';
import toSnakeCase from 'to-snake-case';

import type { DocID } from '../collections/config/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { assertDrizzleAdapter, isDrizzleAdapter } from './guards.js';

export type CompareAndSetProps = {
  req: FrogBotRequest | PayloadRequest;
  collection: string;
  where: Where;
  data: Record<string, unknown>;
  /** Set `updatedAt` to now. Default `true`; a backfill that doesn't change the record passes `false`. */
  touch?: boolean;
};

export type UpdateColumnsProps = {
  req: FrogBotRequest | PayloadRequest;
  collection: string;
  where: Where;
  /** Top-level columns only, such as a text or date field. Writes no `updatedAt`. */
  data: Record<string, unknown>;
};

export type UpdateIfVersionProps = {
  req: FrogBotRequest | PayloadRequest;
  collection: string;
  id: DocID;
  version: number;
  data: Record<string, unknown>;
};

const MONGO_PACKAGES = new Set(['@frogbotai/db-mongodb', '@payloadcms/db-mongodb']);

export async function compareAndSet({
  req,
  collection,
  where,
  data,
  touch = true,
}: CompareAndSetProps): Promise<boolean> {
  const database = getDatabase(req);
  const update = touch ? { ...data, updatedAt: new Date().toISOString() } : data;

  if (MONGO_PACKAGES.has(database.packageName)) {
    const result = await database.updateOne({
      collection,
      where,
      data: withoutUndefined(touch ? update : keepUpdatedAt(update)),
      req: req as PayloadRequest,
      returning: true,
    });

    return result !== null;
  }

  const adapter = assertDrizzleAdapter(database, 'Atomic updates');
  const tableName = adapter.tableNameMap?.get(toSnakeCase(collection));

  if (!tableName) {
    throw new Error(`[frogbot] Collection '${collection}' requires an atomic database adapter.`);
  }

  const table = adapter.tables[tableName];
  const fields = adapter.payload.collections[collection].config.flattenedFields;
  const query = buildQuery({ adapter, tableName, fields, where });

  if (query.joins.length) {
    throw new Error(`[frogbot] Atomic '${collection}' predicates must use top-level fields.`);
  }

  const columns = toColumns({ data: update, fields });

  for (const key of Object.keys(columns)) {
    if (!(key in table)) {
      throw new Error(`[frogbot] Atomic '${collection}' updates cannot write field '${key}'.`);
    }
  }

  const db = await sessionDatabase(adapter, req);

  const rows: unknown[] = is(db, PgDatabase)
    ? await db.update(table).set(columns).where(query.where).returning({ id: table.id })
    : await updateSQLite({ db, table, columns, where: query.where });

  adapter.lastWriteTimestamp = Date.now();

  return rows.length > 0;
}

/**
 * Writes the same columns to every row `where` matches in one statement, inside the request's
 * transaction, running no hooks and adding no versions: for a plugin's own bookkeeping fields.
 */
export async function updateColumns({
  req,
  collection,
  where,
  data,
}: UpdateColumnsProps): Promise<void> {
  const database = getDatabase(req);

  if (MONGO_PACKAGES.has(database.packageName)) {
    await database.updateMany({
      collection,
      where,
      data: withoutUndefined(keepUpdatedAt(data)),
      req: req as PayloadRequest,
      returning: false,
    });

    return;
  }

  const adapter = assertDrizzleAdapter(database, 'Bulk column updates');
  const tableName = adapter.tableNameMap?.get(toSnakeCase(collection));

  if (!tableName) {
    throw new Error(`[frogbot] Collection '${collection}' requires a SQL or MongoDB adapter.`);
  }

  const table = adapter.tables[tableName];
  const fields = adapter.payload.collections[collection].config.flattenedFields;
  const query = buildQuery({ adapter, tableName, fields, where });

  if (query.joins.length) {
    throw new Error(`[frogbot] Bulk '${collection}' predicates must use top-level fields.`);
  }

  const columns = toColumns({ data, fields });

  for (const key of Object.keys(columns)) {
    if (!(key in table)) {
      throw new Error(`[frogbot] Bulk '${collection}' updates cannot write field '${key}'.`);
    }
  }

  const db = await sessionDatabase(adapter, req);

  if (is(db, PgDatabase)) await db.update(table).set(columns).where(query.where);
  else await updateSQLite({ db, table, columns, where: query.where });

  adapter.lastWriteTimestamp = Date.now();
}

export async function updateIfVersion({
  req,
  collection,
  id,
  version,
  data,
}: UpdateIfVersionProps): Promise<boolean> {
  return compareAndSet({
    req,
    collection,
    where: { and: [{ id: { equals: id } }, { version: { equals: version } }] },
    data: { ...data, version: version + 1 },
  });
}

export type LockDocumentProps = {
  req: FrogBotRequest | PayloadRequest;
  collection: string;
  id: DocID;
  /** Ordinary saves share the lock; a guarded update takes it alone. */
  shared: boolean;
};

/**
 * On Postgres, takes a transaction-scoped advisory lock on one document. Shared holders never wait
 * on each other, so ordinary saves, including one a hook starts without `req`, run as before; an
 * exclusive holder waits for every shared one and blocks new ones until its transaction ends. Other
 * databases need none: SQLite's transaction holds the database's write lock, and a MongoDB
 * transaction that writes a document another one changed since it began fails with a write conflict.
 */
export async function lockDocument({
  req,
  collection,
  id,
  shared,
}: LockDocumentProps): Promise<void> {
  const database = getDatabase(req);

  if (!isDrizzleAdapter(database)) return;

  const db = await sessionDatabase(database, req);

  if (!is(db, PgDatabase)) return;

  const key = `frogbot:${collection}:${String(id)}`;

  await db.execute(
    shared
      ? sql`select pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`
      : sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
  );
}

async function updateSQLite({
  db,
  table,
  columns,
  where,
}: {
  db: Pick<BaseSQLiteDatabase<'async', unknown>, 'update'>;
  table: SQLiteTable & { id: SQLiteColumn };
  columns: Record<string, unknown>;
  where: SQL | undefined;
}): Promise<unknown[]> {
  return db.update(table).set(columns).where(where).returning({ id: table.id });
}

export function getDatabase(req: FrogBotRequest | PayloadRequest): DatabaseAdapter {
  return 'frogbot' in req ? req.frogbot.db : req.payload.db;
}

export async function sessionDatabase(
  adapter: DrizzleAdapter,
  req: FrogBotRequest | PayloadRequest,
): Promise<DrizzleAdapter['drizzle'] | DrizzleAdapter['sessions'][string]['db']> {
  const transactionID = await req.transactionID;

  return (
    (transactionID && adapter.sessions[transactionID]?.db) ||
    adapter.primaryDrizzle ||
    adapter.drizzle
  );
}

export function toColumns({
  data,
  fields,
}: {
  data: Record<string, unknown>;
  fields: FlattenedField[];
}): Record<string, unknown> {
  const columns: Record<string, unknown> = {};

  for (const [name, value] of Object.entries(data)) {
    const field = fields.find((candidate) => candidate.name === name);

    if (field?.type !== 'group' || value === null || typeof value !== 'object') {
      columns[name] = value;

      continue;
    }

    for (const [subfield, subvalue] of Object.entries(value)) {
      columns[`${name}_${subfield}`] = subvalue;
    }
  }

  return columns;
}

function keepUpdatedAt(data: Record<string, unknown>): Record<string, unknown> {
  return { updatedAt: null, ...data };
}

function withoutUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutUndefined) as T;

  if (value === null || typeof value !== 'object' || value.constructor !== Object) return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .map(([key, entry]) => [key, withoutUndefined(entry)]),
  ) as T;
}
