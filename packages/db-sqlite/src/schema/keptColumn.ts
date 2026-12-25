import type { RawColumn } from 'frogbot/internal';

import type { LiveColumn, LiveTable } from './live.js';

const nowDefault = /^\(?strftime\('%Y-%m-%dT%H:%M:%fZ', 'now'\)\)?$/;

/** A live column as Payload's raw schema spells it, nullable unless it has a default. */
export function keptColumn(live: LiveColumn, table: LiveTable): RawColumn {
  const column: RawColumn = { name: live.name, type: 'text' };

  if (live.type === 'integer') column.type = 'integer';
  else if (live.type === 'numeric' || live.type === 'real') column.type = 'numeric';
  else if (live.type === 'text(36)') column.type = 'uuid';

  if (live.primaryKey) {
    column.primaryKey = true;

    if (table.autoIncrement && column.type === 'integer') column.autoIncrement = true;
  }

  const value = live.default;

  if (value !== null && nowDefault.test(value)) {
    column.type = 'timestamp';
    column.defaultNow = true;
  } else if (value !== null) {
    if (/^'.*'$/s.test(value)) column.default = value.slice(1, -1).replaceAll("''", "'");
    else if (/^-?\d+(\.\d+)?$/.test(value)) column.default = Number(value);
    else if (value === 'true' || value === 'false') column.default = value === 'true';
  }

  if (live.notNull && (column.default !== undefined || column.defaultNow)) {
    column.notNull = true;
  }

  return column;
}
