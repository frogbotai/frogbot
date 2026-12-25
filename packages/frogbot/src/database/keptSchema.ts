/** The part of Payload's drizzle `RawTable` (`@payloadcms/drizzle` types) a schema sync reads and writes. */
export type RawColumn = {
  name: string;
  type: string;
  notNull?: boolean;
  primaryKey?: boolean;
  autoIncrement?: boolean;
  default?: unknown;
  defaultNow?: boolean;
  defaultRandom?: boolean;
  [key: string]: unknown;
};

type RawForeignKey = {
  name: string;
  columns: string[];
  foreignColumns: { name: string; table: string }[];
  onDelete?: string;
  onUpdate?: string;
};

type RawIndex = {
  name: string;
  on: string | string[];
  unique?: boolean;
};

export type RawTable = {
  name: string;
  columns: Record<string, RawColumn>;
  foreignKeys?: Record<string, RawForeignKey>;
  indexes?: Record<string, RawIndex>;
};

/** A foreign key of a table in the live database. */
export type LiveForeignKey = {
  name: string;
  columns: string[];
  table: string;
  foreignColumns: string[];
  onDelete: string;
};

/** A plain index on columns of a table in the live database. */
export type LiveIndex = {
  name: string;
  columns: string[];
  unique: boolean;
};

type LiveTable = {
  name: string;
  columns: { name: string; notNull: boolean }[];
  foreignKeys: LiveForeignKey[];
  indexes: LiveIndex[];
};

/** A live table or column the code no longer has. */
export type Kept =
  { kind: 'table'; table: string } | { kind: 'column'; table: string; column: string };

const keptKey = (column: string) => `__frogbot_kept_${column}`;

const keyOf = (table: RawTable | undefined, column: string) =>
  table ? Object.entries(table.columns).find(([, raw]) => raw.name === column)?.[0] : undefined;

function keepForeignKeys(
  raw: RawTable,
  live: LiveTable,
  tables: Map<string, RawTable>,
  only?: Set<string>,
) {
  const names = new Set(Object.values(raw.foreignKeys ?? {}).map(({ name }) => name));

  for (const fk of live.foreignKeys) {
    if (names.has(fk.name)) continue;
    if (only && !fk.columns.some((column) => only.has(column))) continue;

    const target = tables.get(fk.table);
    const columns = fk.columns.map((column) => keyOf(raw, column));
    const foreignColumns = fk.foreignColumns.map((column) => keyOf(target, column));

    if (columns.includes(undefined) || foreignColumns.includes(undefined)) continue;

    const key: RawForeignKey = {
      name: fk.name,
      columns: columns as string[],
      foreignColumns: (foreignColumns as string[]).map((name) => ({ name, table: fk.table })),
    };

    if (fk.onDelete !== 'no action') key.onDelete = fk.onDelete;

    raw.foreignKeys = { ...raw.foreignKeys, [key.name]: key };
  }
}

function keepIndexes(raw: RawTable, live: LiveTable, only?: Set<string>) {
  const names = new Set(Object.values(raw.indexes ?? {}).map(({ name }) => name));

  for (const index of live.indexes) {
    if (names.has(index.name)) continue;
    if (only && !index.columns.some((column) => only.has(column))) continue;

    const on = index.columns.map((column) => keyOf(raw, column));

    if (on.includes(undefined)) continue;

    raw.indexes = {
      ...raw.indexes,
      [index.name]: { name: index.name, on: on as string[], unique: index.unique },
    };
  }
}

/**
 * Makes Payload's raw schema additive-only against the live database, in place:
 * - every live table and column the code lacks comes back with its live type, nullable, so push never drops one
 *   and drizzle-kit's rename pickers, which open only when one diff creates and deletes, never open;
 * - `NOT NULL` stays only on primary keys, columns already `NOT NULL`, new columns with a default, new columns
 *   of a table that `canRequire` allows, and new tables, so `required` never makes push delete rows or rebuild
 *   a table to tighten it.
 *
 * `keptColumn` spells a live column as a raw one. `canRequire` says whether a required column with no default
 * can be added to a live table.
 */
export function keepLiveSchema<Table extends LiveTable>({
  tables,
  live,
  keptColumn,
  canRequire,
}: {
  tables: Record<string, RawTable>;
  live: Map<string, Table>;
  keptColumn: (column: Table['columns'][number], table: Table) => RawColumn;
  canRequire: (table: Table) => boolean;
}): Kept[] {
  const kept: Kept[] = [];
  const byName = new Map(Object.values(tables).map((raw) => [raw.name, raw]));

  for (const raw of byName.values()) {
    const liveTable = live.get(raw.name);

    if (!liveTable) continue;

    const liveColumns = new Map(liveTable.columns.map((column) => [column.name, column]));

    for (const column of Object.values(raw.columns)) {
      if (!column.notNull || column.primaryKey) continue;

      const hasDefault = column.default !== undefined || column.defaultNow === true;
      const liveColumn = liveColumns.get(column.name);
      const loosen = liveColumn ? !liveColumn.notNull : !hasDefault && !canRequire(liveTable);

      if (loosen) column.notNull = false;
    }
  }

  for (const liveTable of live.values()) {
    const raw = byName.get(liveTable.name);

    if (raw) {
      const known = new Set(Object.values(raw.columns).map(({ name }) => name));
      const missing = liveTable.columns.filter(({ name }) => !known.has(name));

      for (const column of missing) {
        raw.columns[keptKey(column.name)] = { ...keptColumn(column, liveTable), primaryKey: false };
        kept.push({ kind: 'column', table: raw.name, column: column.name });
      }

      continue;
    }

    const table: RawTable = {
      name: liveTable.name,
      columns: Object.fromEntries(
        liveTable.columns.map((column) => [column.name, keptColumn(column, liveTable)]),
      ),
    };

    tables[liveTable.name] = table;
    byName.set(liveTable.name, table);
    kept.push({ kind: 'table', table: liveTable.name });
  }

  for (const liveTable of live.values()) {
    const raw = byName.get(liveTable.name)!;
    const isKept = kept.some((item) => item.kind === 'table' && item.table === liveTable.name);
    const only = isKept
      ? undefined
      : new Set(
          kept.flatMap((item) =>
            item.kind === 'column' && item.table === liveTable.name ? [item.column] : [],
          ),
        );

    if (only?.size === 0) continue;

    keepForeignKeys(raw, liveTable, byName, only);
    keepIndexes(raw, liveTable, only);
  }

  return kept;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function shown(item: Kept, kept: Kept[]): boolean {
  if (/^(payload|frogbot)_|^_.+_v(_|$)/.test(item.table)) return false;

  return !kept.some(
    (other) =>
      other.kind === 'table' &&
      other.table !== item.table &&
      item.table.startsWith(`${other.table}_`),
  );
}

/**
 * One line naming every kept table and column a user would recognize, or none. Version and internal
 * tables stay quiet. It carries no counts, so it changes only when the kept set does.
 */
export function keptSummary(kept: Kept[]): string[] {
  const items = kept.filter((item) => shown(item, kept));

  if (!items.length) return [];

  const columns = items.filter((item) => item.kind === 'column').length;
  const tables = items.length - columns;
  const counts = [
    ...(columns ? [plural(columns, 'removed column', 'removed columns')] : []),
    ...(tables ? [plural(tables, 'removed table', 'removed tables')] : []),
  ];

  const names = items.map((item) =>
    item.kind === 'table' ? item.table : `${item.table}.${item.column}`,
  );

  return [
    `Schema sync kept ${counts.join(' and ')} with their data, hidden: ${names.join(', ')}. Nothing is deleted; a field or collection added back shows its data again.`,
  ];
}
