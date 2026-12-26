import type { RequireDrizzleKit } from '@payloadcms/drizzle';
import type { PostgresSchemaHook } from '@payloadcms/drizzle/postgres';
import { sql } from 'drizzle-orm';
import { customType, index as pgIndex, type PgTable } from 'drizzle-orm/pg-core';

import type { PostgresAdapter } from '../../../database/guards.js';
import { searchColumnPrefix } from '../../../database/searchColumn.js';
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

type LiveIndex = { columns: string[]; isPlain: boolean; method: string; name: string };

type LiveColumn = StoredColumn & { indexes: LiveIndex[] };

async function readLiveColumns(
  drizzle: PostgresAdapter['drizzle'],
  adapter: PostgresAdapter,
): Promise<LiveColumn[]> {
  const { rows } = await drizzle.execute<Omit<LiveColumn, 'index'>>(sql`
    select c.relname as "table", a.attname as "column", coalesce((
      select json_agg(json_build_object(
        'name', i.relname,
        'method', m.amname,
        'isPlain', x.indpred is null and x.indisvalid,
        'columns', array(
          select k.attname from unnest(x.indkey::int2[]) with ordinality u(attnum, position)
          join pg_attribute k on k.attrelid = c.oid and k.attnum = u.attnum
          order by u.position
        )
      ) order by i.oid)
      from pg_index x
      join pg_class i on i.oid = x.indexrelid
      join pg_am m on m.oid = i.relam
      where x.indrelid = c.oid and x.indexprs is null and a.attnum = any(x.indkey)
    ), '[]') as "indexes"
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = ${adapter.schemaName ?? 'public'} and c.relkind in ('r', 'p')
      and a.attgenerated = 's' and starts_with(a.attname::text, ${searchColumnPrefix})
    order by c.relname, a.attnum
  `);

  const expected = new Set(getDocumentColumns(adapter).map(({ index }) => index));

  return rows.map((row) => {
    const candidates = row.indexes.filter(
      ({ columns, isPlain, method }) => isPlain && method === 'gin' && columns.length === 1,
    );

    const own = candidates.find(({ name }) => expected.has(name)) ?? candidates[0];

    return { ...row, index: own?.name ?? null };
  });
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
  stored: LiveColumn[];
}): Record<string, unknown> {
  const tables = new Map<string, PgTable>();

  for (const { column, indexes, table } of stored) {
    if (!schema[table]) continue;

    const copy = tables.get(table) ?? cloneTable(schema[table] as PgTable);

    tables.set(table, copy);

    extendTable({
      table: copy,
      columns: { [column]: tsvector(column).generatedAlwaysAs(sql`null`) },
      extraConfig: (columns) =>
        Object.fromEntries(
          indexes.flatMap(({ columns: names, method, name }) => {
            const [first, ...rest] = names.flatMap(
              (key) => Object.values(columns).find((candidate) => candidate.name === key) ?? [],
            );

            return rest.length === names.length - 1
              ? [[name, pgIndex(name).using(method, first, ...rest)]]
              : [];
          }),
        ),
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
      generateDrizzleJson: (schema) => {
        const snapshot = kit.generateDrizzleJson(schema);
        const search = getDocumentColumns(adapter);

        return snapshot instanceof Promise
          ? snapshot.then((resolved) => addSearchSnapshot(resolved, search))
          : addSearchSnapshot(snapshot, search);
      },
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
        const stored = await readLiveColumns(database, adapter);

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
