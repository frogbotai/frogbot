import { columnList, createIndex, dropIndex } from './guard.js';
import type { LiveSchema } from './live.js';

/** A column of the schema a push is building; `hasDefault` means an SQL DEFAULT, not a JavaScript one. */
export type NewColumn = { name: string; notNull: boolean; hasDefault: boolean };

const quoted = String.raw`[\`"]?([^\`"\s;(]+)[\`"]?`;

const copy = new RegExp(
  String.raw`^(\s*INSERT\s+INTO\s+[\`"]?__new_([^\`"\s;(]+)[\`"]?\s*)\(([^)]*)\)(\s*SELECT\s+)([\s\S]*?)(\s+FROM\s+${quoted}\s*;?\s*)$`,
  'i',
);

const createNew = /^\s*CREATE\s+TABLE\s+[`"]?__new_([^`"\s;(]+)/i;
const dropTable = new RegExp(String.raw`^\s*DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?${quoted}`, 'i');
const deleteFrom = new RegExp(String.raw`^\s*DELETE\s+FROM\s+${quoted}\s*;?\s*$`, 'i');

/**
 * Trims each drizzle-kit rebuild copy (`INSERT INTO __new_<t>(…) SELECT … FROM <t>`) to the columns the
 * live table has: drizzle-kit also names the columns it adds, which the old table lacks
 * (https://github.com/drizzle-team/drizzle-orm/issues/1313), so SQLite refuses the whole push.
 */
export function copyLiveColumns(statements: string[], live: LiveSchema): string[] {
  return statements.map((statement) => {
    const match = copy.exec(statement);

    if (!match || match[2] !== match[7]) return statement;

    const table = live.get(match[7]);
    const into = columnList(match[3]);
    const from = match[5].split(',').map((part) => part.trim());

    if (!table || into.length !== from.length) return statement;

    const has = new Set(table.columns.map((column) => column.name));
    const keep = into.flatMap((name, i) => (has.has(name) ? [i] : []));

    if (keep.length === into.length) return statement;

    const list = (parts: string[]) => keep.map((i) => parts[i]).join(', ');

    return `${match[1]}(${list(into.map((name) => `"${name}"`))})${match[4]}${list(from)}${match[6]}`;
  });
}

/**
 * Replaces a `DELETE FROM <t>` drizzle-kit adds before giving a live table a required column, when every
 * required column the table gains has a default: drizzle-kit reads a falsy default such as `false` as
 * none, though the column it writes has it. A rebuild it emptied this way also lost its copy, so the copy
 * of every live column the new table has goes back before the old table is dropped. Any other delete
 * stays, so the loss guard refuses it.
 */
export function keepDefaultedRows(
  statements: string[],
  live: LiveSchema,
  tables: Map<string, NewColumn[]>,
): string[] {
  const defaulted = (name: string) => {
    const table = live.get(name);
    const columns = tables.get(name);

    if (!table || !columns) return false;

    const has = new Set(table.columns.map((column) => column.name));

    return columns.every((column) => has.has(column.name) || !column.notNull || column.hasDefault);
  };

  const emptied = new Set<string>();
  const kept: string[] = [];

  for (const statement of statements) {
    const deleted = deleteFrom.exec(statement)?.[1];

    if (deleted !== undefined && defaulted(deleted)) {
      emptied.add(deleted);
      continue;
    }

    const dropped = dropTable.exec(statement)?.[1];
    const rebuilt =
      dropped !== undefined &&
      emptied.has(dropped) &&
      kept.some((earlier) => createNew.exec(earlier)?.[1] === dropped) &&
      !kept.some((earlier) => copy.exec(earlier)?.[2] === dropped);

    if (rebuilt) {
      const has = new Set(live.get(dropped)?.columns.map((column) => column.name));
      const names = (tables.get(dropped) ?? [])
        .filter((column) => has.has(column.name))
        .map((column) => `"${column.name}"`)
        .join(', ');

      kept.push(`INSERT INTO \`__new_${dropped}\`(${names}) SELECT ${names} FROM \`${dropped}\`;`);
    }

    kept.push(statement);
  }

  return kept;
}

/**
 * Drops a `CREATE INDEX` the push already ran: drizzle-kit repeats every index of a table it rebuilds. A `DROP INDEX`
 * in between makes the next `CREATE INDEX` of that index count again.
 */
export function withoutRepeatedIndexes(statements: string[]): string[] {
  const seen = new Map<string, string>();

  return statements.filter((statement) => {
    const dropped = dropIndex.exec(statement)?.[1];

    if (dropped) {
      seen.delete(dropped);

      return true;
    }

    const index = createIndex.exec(statement)?.[1];
    if (!index) return true;

    const key = statement.trim();

    if (seen.get(index) === key) return false;

    seen.set(index, key);

    return true;
  });
}
