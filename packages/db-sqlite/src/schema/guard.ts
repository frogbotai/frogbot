import type { LiveSchema } from './live.js';

export type Loss =
  | { kind: 'column'; table: string; column: string }
  | { kind: 'table'; table: string }
  | { kind: 'rows'; table: string };

/** A table, column or index name, quoted or bare, captured without its quotes. */
export const quotedName = String.raw`[\`"]?([^\`"\s;(]+)[\`"]?`;

/** drizzle-kit's `__new_<t>`, the table a rebuild copies into, captured as `<t>`. */
export const newTable = String.raw`[\`"]?__new_([^\`"\s;(]+)[\`"]?`;

const dropColumn = new RegExp(
  String.raw`^\s*ALTER\s+TABLE\s+${quotedName}\s+DROP\s+(?:COLUMN\s+)?${quotedName}`,
  'i',
);

export const dropTable = new RegExp(
  String.raw`^\s*DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?${quotedName}`,
  'i',
);

/** A rebuild's `CREATE TABLE __new_<t>`, with its column definitions in the second group. */
export const createNew = new RegExp(
  String.raw`^\s*CREATE\s+TABLE\s+${newTable}\s*\(([\s\S]*)\)\s*;?\s*$`,
  'i',
);

const deleteFrom = new RegExp(String.raw`^\s*DELETE\s+FROM\s+${quotedName}`, 'i');
const insertNew = new RegExp(
  String.raw`^\s*INSERT\s+INTO\s+${newTable}\s*\(([^)]*)\)\s*SELECT\b`,
  'i',
);

const renameNew = new RegExp(
  String.raw`^\s*ALTER\s+TABLE\s+${newTable}\s+RENAME\s+TO\s+${quotedName}`,
  'i',
);

/** The names in a column list such as `"id", `title``, unquoted. */
export const columnList = (list: string) =>
  list
    .split(',')
    .map((part) => part.trim().replace(/^[`"]|[`"]$/g, ''))
    .filter(Boolean);

/**
 * What a push would delete: a dropped column, a deleted row, or a dropped table that isn't
 * the middle of drizzle-kit's SQLite rebuild (`INSERT INTO __new_<t> … SELECT` before, `RENAME TO <t>` after),
 * and a rebuild that leaves a live column behind.
 */
export function findLosses(statements: string[], live: LiveSchema): Loss[] {
  const losses: Loss[] = [];

  statements.forEach((statement, i) => {
    const column = dropColumn.exec(statement);
    if (column) {
      losses.push({ kind: 'column', table: column[1], column: column[2] });

      return;
    }

    const rows = deleteFrom.exec(statement);
    if (rows) {
      losses.push({ kind: 'rows', table: rows[1] });

      return;
    }

    const table = dropTable.exec(statement)?.[1];
    if (!table) return;

    const insert = insertNew.exec(statements[i - 1] ?? '');
    const rename = renameNew.exec(statements[i + 1] ?? '');
    const isRebuild = insert?.[1] === table && rename?.[1] === table && rename[2] === table;
    if (!isRebuild) {
      losses.push({ kind: 'table', table });

      return;
    }

    const copied = new Set(columnList(insert[2]));

    for (const { name: liveColumn } of live.get(table)?.columns ?? []) {
      if (!copied.has(liveColumn)) losses.push({ kind: 'column', table, column: liveColumn });
    }
  });

  return losses;
}

export const dropIndex = new RegExp(
  String.raw`^\s*DROP\s+INDEX\s+(?:IF\s+EXISTS\s+)?${quotedName}\s*;?\s*$`,
  'i',
);

export const createIndex = new RegExp(
  String.raw`^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?${quotedName}`,
  'i',
);

const indexTable = new RegExp(String.raw`\sON\s+${quotedName}`, 'i');

/**
 * Drops `DROP INDEX x` when the same push recreates `x` exactly as it is: drizzle-kit can't compare a partial
 * index's `WHERE`, so it rebuilds FrogBot's `payload_jobs_job_id_live_idx` on every push. An index on a table the
 * push rebuilds stays, because dropping the old table drops it.
 */
export function withoutNoOps(statements: string[], live: LiveSchema): string[] {
  const existing = new Map<string, string>();

  for (const table of live.values()) {
    for (const [index, sql] of table.indexSql) existing.set(index, sql.trim());
  }

  const rebuilt = new Set(statements.map((statement) => createNew.exec(statement)?.[1]));
  const same = new Set<string>();

  for (const statement of statements) {
    const index = createIndex.exec(statement)?.[1];
    const table = indexTable.exec(statement)?.[1];
    const unchanged = existing.get(index ?? '') === statement.trim().replace(/;$/, '');

    if (index && unchanged && !rebuilt.has(table)) same.add(index);
  }

  return statements.filter((statement) => {
    const index = dropIndex.exec(statement)?.[1] ?? createIndex.exec(statement)?.[1];

    return !index || !same.has(index);
  });
}

export type TypeChange = { table: string; column: string; from: string; to: string };

const columnDefinition = /(?:^|[(,])\s*[`"]([^`"]+)[`"]\s+([a-z]+(?:\s*\(\s*\d+\s*\))?)/gi;

/** SQLite's type affinity rules (https://www.sqlite.org/datatype3.html#determination_of_column_affinity). */
export function affinity(type: string): 'integer' | 'text' | 'blob' | 'real' | 'numeric' {
  const declared = type.toLowerCase();

  if (declared.includes('int')) return 'integer';
  if (/char|clob|text/.test(declared)) return 'text';
  if (declared === '' || declared.includes('blob')) return 'blob';
  if (/real|floa|doub/.test(declared)) return 'real';

  return 'numeric';
}

const isNumeric = (type: string) => ['integer', 'real', 'numeric'].includes(affinity(type));

/**
 * Columns a drizzle-kit table rebuild (`CREATE TABLE __new_<t>`) moves from a text affinity to a
 * numeric one: text that isn't a number stays text there, and Payload reads it back as `null`.
 */
export function findTypeChanges(statements: string[], live: LiveSchema): TypeChange[] {
  const changes: TypeChange[] = [];

  for (const statement of statements) {
    const match = createNew.exec(statement);

    if (!match) continue;

    const table = live.get(match[1]);

    if (!table) continue;

    const current = new Map(table.columns.map((column) => [column.name, column.type]));

    for (const [, column, to] of match[2].matchAll(columnDefinition)) {
      const from = current.get(column);

      if (from !== undefined && !isNumeric(from) && isNumeric(to)) {
        changes.push({ table: table.name, column, from, to: to.toLowerCase() });
      }
    }
  }

  return changes;
}

const statementTable = [
  /^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?(?:__new_)?([^`"\s;(]+)/i,
  /^\s*INSERT\s+INTO\s+[`"]?__new_([^`"\s;(]+)/i,
  /^\s*DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?[`"]?([^`"\s;(]+)/i,
  /^\s*ALTER\s+TABLE\s+[`"]?(?:__new_)?([^`"\s;(]+)/i,
  /^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?\S+\s+ON\s+[`"]?([^`"\s;(]+)/i,
];

const tableOf = (statement: string) =>
  statementTable.map((pattern) => pattern.exec(statement)?.[1]).find(Boolean);

/** Every table a push would create, change or empty, each once, in the order the push first touches it. */
export function changedTables(statements: string[]): string[] {
  const touched = statements.flatMap((statement) => {
    const table = deleteFrom.exec(statement)?.[1] ?? tableOf(statement);

    return table ? [table] : [];
  });

  return [...new Set(touched)];
}

const isPragma = (statement: string) => /^\s*PRAGMA\b/i.test(statement);

/**
 * Drops every statement that would touch a kept table (one the code no longer has), so it stays exactly
 * as it is: drizzle-kit would otherwise rebuild it, copying every row, to match the loosened schema the
 * sync gave it, and recreate its indexes.
 */
export function withoutKeptTables(
  statements: string[],
  kept: Set<string>,
  live: LiveSchema,
): string[] {
  if (!kept.size) return statements;

  const keptIndexes = new Set(
    [...kept].flatMap((table) => [...(live.get(table)?.indexSql.keys() ?? [])]),
  );

  const touches = (statement: string) => {
    const index = dropIndex.exec(statement)?.[1];

    if (index) return keptIndexes.has(index);

    const table = tableOf(statement);

    return table !== undefined && kept.has(table);
  };

  const left = statements.filter((statement) => !touches(statement));

  const paired = left.filter(
    (statement, i) =>
      !(
        /foreign_keys\s*=\s*OFF/i.test(statement) &&
        /foreign_keys\s*=\s*ON/i.test(left[i + 1] ?? '')
      ) &&
      !(
        /foreign_keys\s*=\s*ON/i.test(statement) &&
        /foreign_keys\s*=\s*OFF/i.test(left[i - 1] ?? '')
      ),
  );

  return paired.every(isPragma) ? [] : paired;
}
