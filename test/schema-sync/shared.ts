import { DatabaseSync } from 'node:sqlite';

import { postgresAdapter } from '@frogbotai/db-postgres';
import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import {
  buildConfig,
  type CollectionConfig,
  type SchemaSyncResult,
  type SyncSchema,
} from 'frogbot';
import { BasePayload } from 'payload';

import { closePostgresPool } from '../__helpers/shared/db/postgres.js';

export type Field = NonNullable<CollectionConfig['fields']>[number];

type AfterSchemaInit = NonNullable<Parameters<typeof sqliteAdapter>[0]['afterSchemaInit']>[number];

/** `deals` with only `id` and `title`: code that gets past the sync's reconcile, as a hand-written hook can. */
export const dropDealColumns: AfterSchemaInit = ({ schema }) => ({
  ...schema,
  tables: {
    ...schema.tables,
    deals: sqliteTable('deals', {
      id: integer('id').primaryKey(),
      title: text('title'),
    }),
  },
});

/** `deals` gaining a required `flag` whose default is set in JavaScript, so its column has no SQL default. */
export const addFlagWithoutSqlDefault: AfterSchemaInit = ({ schema }) => ({
  ...schema,
  tables: {
    ...schema.tables,
    deals: sqliteTable('deals', {
      id: integer('id').primaryKey(),
      title: text('title'),
      company: text('company'),
      updatedAt: text('updated_at').notNull(),
      createdAt: text('created_at').notNull(),
      flag: integer('flag')
        .notNull()
        .$defaultFn(() => 1),
    }),
  },
});

/** A connections table as 0.38 made it. */
export const oldConnections: CollectionConfig = {
  slug: 'conns',
  fields: [
    { name: 'piece', type: 'text', required: true },
    { name: 'status', type: 'select', options: ['a', 'b'], defaultValue: 'a', required: true },
  ],
};

/** The same table as 0.42 reshaped it: new columns, one with a falsy default, and a loosened one. */
export const newConnections: CollectionConfig = {
  slug: 'conns',
  fields: [
    { name: 'app', type: 'text', index: true, defaultValue: '' },
    { name: 'holder', type: 'text', required: true },
    { name: 'piece', type: 'text', required: true },
    { name: 'status', type: 'select', options: ['a', 'b'] },
    { name: 'isDefault', type: 'checkbox', defaultValue: false, required: true },
  ],
};

/** Builds a fresh config on `db` (the sync takes over its adapter's `init`), then syncs it. */
export async function sync(
  db: string,
  collections: CollectionConfig[],
  adapter: Partial<Parameters<typeof sqliteAdapter>[0]> = {},
): Promise<SchemaSyncResult> {
  const config = await buildConfig({
    secret: 'schema-sync-test',
    db: sqliteAdapter({ client: { url: `file:${db}` }, ...adapter }),
    typescript: { autoGenerate: false },
    collections,
  });

  const { syncSchema } = (await config._internal.payloadConfig).db as { syncSchema?: SyncSchema };

  if (!syncSchema) throw new Error('syncSchema is unset');

  return syncSchema({ config });
}

/** Builds a fresh config on the Postgres database at `url`, then syncs it. */
export async function syncPostgres(
  url: string,
  collections: CollectionConfig[],
): Promise<SchemaSyncResult> {
  const config = await buildConfig({
    secret: 'schema-sync-test',
    db: postgresAdapter({ pool: { connectionString: url } }),
    typescript: { autoGenerate: false },
    collections,
  });

  const { syncSchema } = (await config._internal.payloadConfig).db as { syncSchema?: SyncSchema };

  if (!syncSchema) throw new Error('syncSchema is unset');

  return syncSchema({ config });
}

/** Read-only: a read-write `node:sqlite` connection closing beside libSQL in one process fails libSQL's next connect. */
export function query<T = Record<string, unknown>>(db: string, sql: string): T[] {
  const conn = new DatabaseSync(db, { readOnly: true });

  try {
    return conn.prepare(sql).all() as T[];
  } finally {
    conn.close();
  }
}

export const count = (db: string, sql: string) => Number(Object.values(query(db, sql)[0])[0]);

export const columns = (db: string, table: string) =>
  query<{ name: string; notnull: number }>(db, `PRAGMA table_info(${table})`);

export const tables = (db: string) =>
  query<{ name: string }>(db, `SELECT name FROM sqlite_master WHERE type = 'table'`).map(
    ({ name }) => name,
  );

export const schemaDump = (db: string) =>
  query(db, `SELECT type, name, sql FROM sqlite_master ORDER BY name`);

export type Logs = { info: string[]; error: string[] };

function captureLogger(logs: Logs) {
  const text = (value: unknown) =>
    typeof value === 'string' ? value : String((value as { msg?: unknown })?.msg ?? '');

  const logger = {
    info: (value: unknown) => logs.info.push(text(value)),
    error: (value: unknown) => logs.error.push(text(value)),
    warn: () => {},
    debug: () => {},
    trace: () => {},
    fatal: () => {},
    child: () => logger,
  };

  return logger;
}

type Connected = { payload: BasePayload; logs: Logs; close: () => Promise<void> };

/** Starts Payload on `db` as `frogbot dev` and `frogbot run` do, with its log lines captured. */
export function connect(db: string, collections: CollectionConfig[]): Promise<Connected> {
  return startApp(sqliteAdapter({ client: { url: `file:${db}` } }), collections);
}

/** Starts Payload on the Postgres database at `url` as `frogbot dev` does, with its log lines captured. */
export function connectPostgres(url: string, collections: CollectionConfig[]): Promise<Connected> {
  return startApp(postgresAdapter({ pool: { connectionString: url } }), collections);
}

/** Starts Payload on `db` with its log lines captured. */
export async function startApp(
  db: Parameters<typeof buildConfig>[0]['db'],
  collections: CollectionConfig[],
): Promise<Connected> {
  const config = await buildConfig({
    secret: 'schema-sync-test',
    db,
    typescript: { autoGenerate: false },
    collections,
  });

  const payloadConfig = await config._internal.payloadConfig;
  const logs: Logs = { info: [], error: [] };

  payloadConfig.logger = captureLogger(logs) as unknown as typeof payloadConfig.logger;
  payloadConfig.jobs = { ...payloadConfig.jobs, autoRun: [] };

  const payload = new BasePayload();

  await payload.init({ config: payloadConfig, cron: false, disableOnInit: true });

  return {
    payload,
    logs,
    close: async () => {
      const { client, pool } = payload.db as unknown as {
        client?: { close: () => void };
        pool?: Parameters<typeof closePostgresPool>[0];
      };

      await payload.destroy();
      client?.close();
      await closePostgresPool(pool);
    },
  };
}
