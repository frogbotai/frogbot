import { id, table, tableOf, unquote } from './guard.js';
import { type LiveSchema, quote } from './live.js';

const text = String.raw`'((?:[^']|'')*)'`;

const addEnumValue = new RegExp(
  String.raw`^\s*ALTER\s+TYPE\s+${table}\s+ADD\s+VALUE\s+(?:IF\s+NOT\s+EXISTS\s+)?${text}`,
  'i',
);

const statementTable = new RegExp(
  String.raw`^\s*(?:CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?|ALTER\s+TABLE)\s+${table}`,
  'i',
);

const setDefault = new RegExp(
  String.raw`^\s*ALTER\s+TABLE\s+${table}\s+ALTER\s+COLUMN\s+${id}\s+SET\s+DEFAULT\s+${text}`,
  'i',
);

const setNotNull = new RegExp(
  String.raw`^\s*ALTER\s+TABLE\s+${table}\s+ALTER\s+COLUMN\s+${id}\s+SET\s+NOT\s+NULL`,
  'i',
);

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The enum value an `ALTER TYPE … ADD VALUE` statement adds, with its type's name; none for any other statement. */
export function addedEnumValue(statement: string): { type: string; value: string } | undefined {
  const match = addEnumValue.exec(statement);

  return match ? { type: tableOf(match), value: match[3].replaceAll("''", "'") } : undefined;
}

/**
 * Splits off what Postgres can't run in the transaction that adds an enum value: a column default set to
 * a value `added` holds for that column's type. A new column is added without the default (and without
 * NOT NULL) now, so its indexes and the rest of the push still run; `later` sets the default, fills the
 * existing rows with it as `ADD COLUMN … DEFAULT` would have, and sets NOT NULL again. Values are matched
 * on the enum type the `ADD VALUE` touched, so the same string in another enum stays put. `deferred` holds
 * the `table.column`s already split off across push passes, so a later pass's `SET DEFAULT` or
 * `SET NOT NULL` for one goes nowhere.
 */
export function splitNewEnumDefaults(
  statements: string[],
  added: Map<string, Set<string>>,
  deferred: Set<string>,
  live: LiveSchema,
): { now: string[]; later: string[] } {
  const now: string[] = [];
  const later: string[] = [];

  for (const statement of statements) {
    if (addEnumValue.test(statement)) {
      now.push(statement);
      continue;
    }

    const notNull = setNotNull.exec(statement);

    if (notNull && deferred.has(`${tableOf(notNull)}.${unquote(notNull[3])}`)) continue;

    const set = setDefault.exec(statement);

    if (set) {
      const column = unquote(set[3]);
      const key = `${tableOf(set)}.${column}`;
      const udt = live.get(tableOf(set))?.columns.find(({ name }) => name === column)?.udt;

      if (deferred.has(key)) continue;

      if (udt && added.get(udt)?.has(set[4].replaceAll("''", "'"))) {
        deferred.add(key);
        later.push(statement);
        continue;
      }
    }

    const match = statementTable.exec(statement);
    const tableName = match && tableOf(match);
    let rewritten = statement;

    for (const [type, values] of added) {
      const column = new RegExp(
        `"((?:[^"]|"")+)"\\s+((?:"(?:[^"]|"")+"\\.)?"${escape(type.replaceAll('"', '""'))}")\\s+DEFAULT\\s+'((?:[^']|'')*)'(\\s+NOT\\s+NULL)?`,
        'gi',
      );

      rewritten = rewritten.replace(
        column,
        (whole, name: string, typeName: string, value: string, notNull?: string) => {
          if (!tableName || !values.has(value.replaceAll("''", "'"))) return whole;

          const target = `ALTER TABLE ${quote(tableName)} ALTER COLUMN "${name}"`;
          const created = /^\s*CREATE\s+TABLE/i.test(statement);

          deferred.add(`${tableName}.${unquote(name)}`);
          later.push(`${target} SET DEFAULT '${value}';`);

          if (created) return `"${name}" ${typeName}${notNull ?? ''}`;

          later.push(`UPDATE ${quote(tableName)} SET "${name}" = DEFAULT WHERE "${name}" IS NULL;`);

          if (notNull) later.push(`${target} SET NOT NULL;`);

          return `"${name}" ${typeName}`;
        },
      );
    }

    now.push(rewritten);
  }

  return { now, later };
}
