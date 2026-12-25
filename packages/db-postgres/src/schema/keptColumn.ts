import type { RawColumn } from 'frogbot/internal';

import type { LiveColumn } from './live.js';

const timestamp = /^timestamp(?:\((\d)\))? with(out)? time zone$/;
const sized = /^(vector|halfvec|sparsevec|bit)\((\d+)\)$/;

const simple: Record<string, string> = {
  'character varying': 'varchar',
  text: 'text',
  integer: 'integer',
  numeric: 'numeric',
  boolean: 'boolean',
  jsonb: 'jsonb',
  uuid: 'uuid',
};

function columnType(live: LiveColumn): { type: string; [key: string]: unknown } {
  if (live.enumValues) return { type: 'enum', enumName: live.udt, options: live.enumValues };

  const time = timestamp.exec(live.type);

  if (time) {
    return {
      type: 'timestamp',
      mode: 'string',
      precision: time[1] === undefined ? undefined : Number(time[1]),
      withTimezone: time[2] === undefined,
    };
  }

  const size = sized.exec(live.type);

  if (size) return { type: size[1], dimensions: Number(size[2]) };
  if (live.type.startsWith('geometry')) return { type: 'geometry' };
  if (live.primaryKey && live.type === 'integer' && live.default?.startsWith('nextval(')) {
    return { type: 'serial' };
  }

  return { type: simple[live.type] ?? 'varchar' };
}

function keptDefault(column: RawColumn, value: string | null): void {
  if (value === null || column.type === 'serial') return;

  if (/^(now\(\)|CURRENT_TIMESTAMP)$/i.test(value)) {
    column.defaultNow = true;

    return;
  }

  if (value === 'gen_random_uuid()') {
    column.defaultRandom = true;

    return;
  }

  const text = /^'((?:[^']|'')*)'(?:::[\w\s."]+)?$/s.exec(value);

  if (text) {
    const literal = text[1].replaceAll("''", "'");

    column.default =
      column.type === 'numeric' || column.type === 'integer'
        ? Number(literal)
        : column.type === 'jsonb'
          ? JSON.parse(literal)
          : literal;
  } else if (/^\(?-?\d+(\.\d+)?\)?(::\w+)?$/.test(value)) {
    column.default = Number(value.replace(/^\(|\)?(::\w+)?$/g, ''));
  } else if (value === 'true' || value === 'false') {
    column.default = value === 'true';
  }
}

/** A live column as Payload's raw schema spells it, nullable unless it is a primary key or has a default. */
export function keptColumn(live: LiveColumn): RawColumn {
  const column: RawColumn = { name: live.name, ...columnType(live) };

  if (live.primaryKey) column.primaryKey = true;

  keptDefault(column, live.default);

  const hasDefault =
    column.default !== undefined || column.defaultNow === true || column.type === 'serial';

  if (live.notNull && (live.primaryKey || hasDefault)) column.notNull = true;

  return column;
}
