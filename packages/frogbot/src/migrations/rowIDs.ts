import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  buildDynamicPredefinedRowIDMigration,
  type DrizzleAdapter,
  migrateSQLRowIDs,
  type PostgresDB,
  pushDevSchema,
  type SQLiteDB,
} from '@payloadcms/drizzle';
import { sql } from 'drizzle-orm';
import type { DynamicMigrationTemplate, Payload } from 'payload';

import { isDrizzleAdapter } from '../database/guards.js';

type Column = { name: string; type: string; primaryKey?: boolean; notNull?: boolean };

type Index = { columns: (string | { expression: string })[] };

type ForeignKey = {
  columnsFrom: string[];
  columnsTo: string[];
  tableTo: string;
  schemaTo?: string;
};

type Table = {
  name: string;
  schema?: string;
  columns: Record<string, Column>;
  foreignKeys: Record<string, ForeignKey>;
  indexes: Record<string, Index>;
};

type Snapshot = { dialect: string; tables: Record<string, Table> };

type Plan = Parameters<typeof migrateSQLRowIDs>[0]['plan'];

type LiveColumns = Map<string, Set<string>>;

const PLAN = /plan: ([\s\S]*) \}\)\s*$/;

/** The adapter's tables that hold array or block rows, keyed by a generated `id` with the public row ID in `_uuid`. */
function rowTables(adapter: DrizzleAdapter): string[] {
  return Object.values(adapter.rawTables).flatMap(({ name, columns }) =>
    columns._uuid && columns._order && columns._parentID && columns.id?.primaryKey ? [name] : [],
  );
}

async function readLiveColumns(adapter: DrizzleAdapter): Promise<LiveColumns> {
  const rows =
    adapter.name === 'postgres'
      ? ((
          await (adapter.drizzle as PostgresDB).execute(
            sql`SELECT table_name AS "table", column_name AS "name" FROM information_schema.columns WHERE table_schema = ${adapter.schemaName || 'public'}`,
          )
        ).rows as { table: string; name: string }[])
      : await (adapter.drizzle as SQLiteDB).all<{ table: string; name: string }>(
          sql`SELECT m.name AS "table", p.name AS "name" FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'`,
        );
  const live: LiveColumns = new Map();

  for (const { table, name } of rows) live.set(table, (live.get(table) ?? new Set()).add(name));

  return live;
}

const indexColumn = (column: Index['columns'][number]) =>
  typeof column === 'string' ? column : column.expression;

/**
 * The schema the database has: this version's schema with each legacy row table keyed by its public
 * row ID again, and without the tables, columns, indexes and foreign keys the database doesn't have yet.
 */
function liveSnapshot(after: Snapshot, live: LiveColumns, legacy: Set<string>): Snapshot {
  const before = structuredClone(after);
  const key = (name: string, schema?: string) =>
    before.dialect === 'postgresql' ? `${schema || 'public'}.${name}` : name;
  const oldIDs = new Map<string, Column>();

  for (const [tableKey, table] of Object.entries(before.tables)) {
    const { _uuid: uuid, ...columns } = table.columns;

    if (!legacy.has(table.name) || !uuid) continue;

    table.columns = { ...columns, id: { ...uuid, name: 'id', primaryKey: true, notNull: true } };
    table.indexes = Object.fromEntries(
      Object.entries(table.indexes).filter(
        ([, index]) => !index.columns.some((column) => indexColumn(column) === '_uuid'),
      ),
    );
    oldIDs.set(tableKey, table.columns.id);
  }

  for (const table of Object.values(before.tables)) {
    for (const foreignKey of Object.values(table.foreignKeys)) {
      const parentID = oldIDs.get(key(foreignKey.tableTo, foreignKey.schemaTo));
      const column = table.columns[foreignKey.columnsFrom[0]];

      if (parentID && column && foreignKey.columnsTo[0] === 'id') column.type = parentID.type;
    }
  }

  for (const [tableKey, table] of Object.entries(before.tables)) {
    const columns = live.get(table.name);

    if (!columns) {
      delete before.tables[tableKey];
      continue;
    }

    table.columns = Object.fromEntries(
      Object.entries(table.columns).filter(([, { name }]) => columns.has(name)),
    );
    table.indexes = Object.fromEntries(
      Object.entries(table.indexes).filter(([, index]) =>
        index.columns.every((column) => columns.has(indexColumn(column))),
      ),
    );
    table.foreignKeys = Object.fromEntries(
      Object.entries(table.foreignKeys).filter(
        ([, foreignKey]) =>
          live.has(foreignKey.tableTo) &&
          foreignKey.columnsFrom.every((column) => columns.has(column)),
      ),
    );
  }

  return before;
}

/** Runs Payload's row ID migration template against `before`, written as the only snapshot of a scratch migration folder. */
async function fromSnapshot(
  adapter: DrizzleAdapter,
  before: Snapshot,
  filePath: string,
): ReturnType<DynamicMigrationTemplate> {
  const dir = mkdtempSync(path.join(tmpdir(), 'frogbot-row-ids-'));

  try {
    writeFileSync(path.join(dir, 'live.json'), JSON.stringify(before));

    const db: DrizzleAdapter = Object.create(adapter, { migrationDir: { value: dir } });
    const payload = Object.create(adapter.payload, { db: { value: db } }) as Payload;

    return await buildDynamicPredefinedRowIDMigration({ packageName: 'frogbot' })({
      filePath,
      payload,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function legacyTables(adapter: DrizzleAdapter, live: LiveColumns): Promise<Set<string>> {
  return new Set(
    rowTables(adapter).filter((name) => {
      const columns = live.get(name);

      return columns?.has('id') && !columns.has('_uuid');
    }),
  );
}

async function currentSnapshot(adapter: DrizzleAdapter, live: LiveColumns, legacy: Set<string>) {
  const { generateDrizzleJson } = await adapter.requireDrizzleKit();

  return liveSnapshot((await generateDrizzleJson(adapter.schema)) as Snapshot, live, legacy);
}

function refuseLostColumns(plan: Plan, live: LiveColumns): void {
  const lost = plan.tables.flatMap(({ name, columns }) =>
    [...(live.get(name) ?? [])]
      .filter((column) => !columns.includes(column))
      .map((column) => `${name}.${column}`),
  );

  if (lost.length) {
    throw new Error(
      `[frogbot] Converting array and block row IDs would drop ${lost.join(', ')}, which this version's fields don't have. Add the fields back, or move those values with a migration first.`,
    );
  }
}

/**
 * Converts a database from before FrogBot 0.45 to Payload 4.0.0-beta.14's array and block row
 * layout: each row table is rebuilt with a generated `id` key and its public row ID in `_uuid`, and
 * every row that points at one is remapped. Does nothing when no table has the old layout. Returns
 * the tables it rebuilt.
 */
export async function convertRowIDs(adapter: object): Promise<string[]> {
  if (!isDrizzleAdapter(adapter)) return [];

  const live = await readLiveColumns(adapter);
  const legacy = await legacyTables(adapter, live);

  if (!legacy.size) return [];

  const dir = mkdtempSync(path.join(tmpdir(), 'frogbot-row-ids-out-'));

  try {
    const { upSQL = '' } = await fromSnapshot(
      adapter,
      await currentSnapshot(adapter, live, legacy),
      path.join(dir, 'row_ids'),
    );
    const match = PLAN.exec(upSQL);

    if (!match) return [];

    const plan = JSON.parse(match[1]) as Plan;

    refuseLostColumns(plan, live);
    await migrateSQLRowIDs({ db: adapter.drizzle, plan });

    const tables = plan.tables.map(({ name }) => name);

    adapter.payload.logger.info(
      `[frogbot] Converted array and block row IDs in ${tables.join(', ')}.`,
    );

    return tables;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Runs Payload's dev push (`pushDevSchema`) after `convertRowIDs`, instead of inside `connect`, where
 * it refuses a database with the old array and block row layout.
 */
export function installRowIDConversion(database: object): void {
  if (!isDrizzleAdapter(database)) return;

  if (process.env.NODE_ENV !== 'production') {
    // Workaround: https://github.com/drizzle-team/drizzle-orm/issues/4484, remove when drizzle-kit adds no array methods
    Object.defineProperty(Array.prototype, 'random', {
      configurable: true,
      enumerable: false,
      writable: true,
    });
  }

  const { connect } = database;

  if (!connect) return;

  database.connect = async function (this: DrizzleAdapter, options) {
    const push = this.push;

    if (
      process.env.NODE_ENV === 'production' ||
      process.env.PAYLOAD_MIGRATING === 'true' ||
      push === false
    ) {
      return connect.call(this, options);
    }

    this.push = false;

    try {
      await connect.call(this, options);
    } finally {
      this.push = push;
    }

    await convertRowIDs(this);
    await pushDevSchema(this);
  };
}

/**
 * `frogbot migrate:create upgrade --file frogbot/migrations/upgrade-0.45` on SQL: Payload's row ID
 * migration, diffed from the latest migration snapshot, or from the database when the app has none.
 */
export const rowIDMigration: DynamicMigrationTemplate = async ({ filePath, payload }) => {
  const adapter = payload.db;

  if (!isDrizzleAdapter(adapter)) return {};

  const hasSnapshot =
    existsSync(adapter.migrationDir) &&
    readdirSync(adapter.migrationDir).some((file) => file.endsWith('.json'));

  const live = hasSnapshot ? undefined : await readLiveColumns(adapter);
  const { imports, upSQL } = live
    ? await fromSnapshot(
        adapter,
        await currentSnapshot(adapter, live, await legacyTables(adapter, live)),
        filePath,
      )
    : await buildDynamicPredefinedRowIDMigration({ packageName: 'frogbot' })({ filePath, payload });

  return {
    imports: imports && "import { migrateSQLRowIDs } from 'frogbot/migrations'",
    upSQL,
    downSQL: '// The row ID conversion has no down migration: restore the backup taken before it.',
  };
};
