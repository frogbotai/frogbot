import type { RequireDrizzleKit } from '@payloadcms/drizzle';
import type { PostgresSchemaHook } from '@payloadcms/drizzle/postgres';
import { sql } from 'drizzle-orm';
import { customType, index as pgIndex, type PgTable } from 'drizzle-orm/pg-core';

import type { PostgresAdapter } from '../../../database/guards.js';
import { getDocumentColumns } from './documentColumns.js';
import {
  addSearchSnapshot,
  getDocumentStatements,
  splitSearchSnapshot,
  type StoredColumn,
} from './documentMigration.js';

type ExtendTable = Parameters<PostgresSchemaHook>[0]['extendTable'];

type PushResult = {
  apply: () => Promise<void>;
  hasDataLoss: boolean;
  statementsToExecute: string[];
  warnings: string[];
};

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

const columnSymbols = [Symbol.for('drizzle:Columns'), Symbol.for('drizzle:ExtraConfigColumns')];

async function readStoredColumns(
  drizzle: PostgresAdapter['drizzle'],
  schemaName: string | undefined,
): Promise<StoredColumn[]> {
  const { rows } = await drizzle.execute<StoredColumn>(sql`
    select c.relname as "table", a.attname as "column", i.relname as "index"
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_index x on x.indrelid = c.oid and a.attnum = any(x.indkey)
    left join pg_class i on i.oid = x.indexrelid
    where n.nspname = ${schemaName ?? 'public'} and c.relkind in ('r', 'p')
      and a.attgenerated = 's' and a.attname like 'frogbot\\_search\\_%'
    order by c.relname, a.attnum
  `);

  return rows;
}

function cloneTable(table: PgTable): PgTable {
  const copy = Object.create(
    Object.getPrototypeOf(table),
    Object.getOwnPropertyDescriptors(table),
  ) as PgTable & Record<symbol, object>;

  for (const symbol of columnSymbols) copy[symbol] = { ...copy[symbol] };

  return copy;
}

function withStoredColumns({
  extendTable,
  schema,
  stored,
}: {
  extendTable: ExtendTable;
  schema: Record<string, unknown>;
  stored: StoredColumn[];
}): Record<string, unknown> {
  const tables = new Map<string, PgTable>();

  for (const { column, index, table } of stored) {
    if (!schema[table]) continue;

    const copy = tables.get(table) ?? cloneTable(schema[table] as PgTable);

    tables.set(table, copy);

    extendTable({
      table: copy,
      columns: { [column]: tsvector(column).generatedAlwaysAs(sql`null`) },
      extraConfig: (columns) =>
        index ? { [index]: pgIndex(index).using('gin', columns[column]) } : {},
    });
  }

  return { ...schema, ...Object.fromEntries(tables) };
}

/** Keeps document columns out of the Drizzle tables, and adds them to development push and migrations. */
export function installDocumentColumns(adapter: PostgresAdapter): void {
  const { requireDrizzleKit } = adapter;
  let extendTable: ExtendTable;

  adapter.afterSchemaInit.push((args) => {
    extendTable = args.extendTable;

    return args.schema;
  });

  adapter.requireDrizzleKit = (async () => {
    const kit = await requireDrizzleKit();
    const { schemaName } = adapter;

    return {
      ...kit,
      generateDrizzleJson: async (schema) =>
        addSearchSnapshot(await kit.generateDrizzleJson(schema), getDocumentColumns(adapter)),
      generateMigration: async (previous, next) => {
        const [previousSnapshot, previousSearch] = splitSearchSnapshot(previous);
        const [nextSnapshot, nextSearch] = splitSearchSnapshot(next);
        const statements = await kit.generateMigration(previousSnapshot, nextSnapshot);

        const { after, before } = getDocumentStatements({
          next: nextSearch,
          previous: previousSearch,
          schemaName,
          statements,
        });

        return [...before, ...statements, ...after];
      },
      pushSchema: async (schema, drizzle, ...args) => {
        const database = drizzle as PostgresAdapter['drizzle'];
        const stored = await readStoredColumns(database, schemaName);

        const push = (await kit.pushSchema(
          withStoredColumns({ extendTable, schema, stored }),
          drizzle,
          ...args,
        )) as PushResult;

        const { after, before } = getDocumentStatements({
          next: getDocumentColumns(adapter),
          previous: stored,
          schemaName,
          statements: push.statementsToExecute,
        });

        const run = async (statements: string[]) => {
          for (const statement of statements) await database.execute(sql.raw(statement));
        };

        return {
          ...push,
          apply: async () => {
            await run(before);
            await push.apply();
            await run(after);
          },
          statementsToExecute: [...before, ...push.statementsToExecute, ...after],
        };
      },
    };
  }) satisfies RequireDrizzleKit;
}
