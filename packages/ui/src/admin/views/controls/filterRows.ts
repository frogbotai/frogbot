import type { Where } from 'payload';

/** How a field is filtered: which operators it offers and which value input it shows. */
export type FilterKind = 'checkbox' | 'date' | 'number' | 'relationship' | 'select' | 'text';

export type FilterOperatorId =
  | 'after'
  | 'any'
  | 'before'
  | 'checked'
  | 'contains'
  | 'empty'
  | 'gt'
  | 'gte'
  | 'is'
  | 'isNot'
  | 'lt'
  | 'lte'
  | 'none'
  | 'notContains'
  | 'notEmpty'
  | 'on'
  | 'onOrAfter'
  | 'onOrBefore'
  | 'unchecked';

export type FilterOperator = { id: FilterOperatorId; label: string };

/** One filter row. `raw` keeps a condition the builder can't show as a row, written back as is. */
export type FilterRow = {
  field: string;
  operator: FilterOperatorId;
  raw?: Where;
  value?: unknown;
};

export type FilterConjunction = 'and' | 'or';

export type FilterState = { conjunction: FilterConjunction; rows: FilterRow[] };

/** The most filters a person can add; the view's own `filter` doesn't count. */
export const MAX_FILTERS = 20;

const KINDS: Record<string, FilterKind> = {
  checkbox: 'checkbox',
  code: 'text',
  date: 'date',
  email: 'text',
  number: 'number',
  radio: 'select',
  relationship: 'relationship',
  select: 'select',
  text: 'text',
  textarea: 'text',
  upload: 'relationship',
};

/** The filter kind of a Payload field type, or undefined when it can't be filtered here. */
export function filterKind(type: string): FilterKind | undefined {
  return KINDS[type];
}

const op = (id: FilterOperatorId, label: string): FilterOperator => ({ id, label });

const emptyOps = [op('empty', 'is empty'), op('notEmpty', 'is not empty')];

/** The operators each kind offers, in words, first one the default. */
export const OPERATORS: Record<FilterKind, FilterOperator[]> = {
  checkbox: [op('checked', 'is checked'), op('unchecked', 'is not checked')],
  date: [
    op('on', 'is'),
    op('before', 'is before'),
    op('after', 'is after'),
    op('onOrBefore', 'is on or before'),
    op('onOrAfter', 'is on or after'),
    ...emptyOps,
  ],
  number: [
    op('is', '='),
    op('isNot', '≠'),
    op('lt', '<'),
    op('gt', '>'),
    op('lte', '≤'),
    op('gte', '≥'),
    ...emptyOps,
  ],
  relationship: [
    op('is', 'is'),
    op('isNot', 'is not'),
    op('any', 'is any of'),
    op('none', 'is none of'),
    ...emptyOps,
  ],
  select: [
    op('is', 'is'),
    op('isNot', 'is not'),
    op('any', 'is any of'),
    op('none', 'is none of'),
    ...emptyOps,
  ],
  text: [
    op('contains', 'contains'),
    op('notContains', "doesn't contain"),
    op('is', 'is'),
    op('isNot', 'is not'),
    ...emptyOps,
  ],
};

const VALUELESS = new Set<FilterOperatorId>(['checked', 'empty', 'notEmpty', 'unchecked']);

/** Operators whose value is a list. */
export const MULTI = new Set<FilterOperatorId>(['any', 'none']);

const PAYLOAD_OPS: Partial<Record<FilterOperatorId, string>> = {
  any: 'in',
  contains: 'like',
  gt: 'greater_than',
  gte: 'greater_than_equal',
  is: 'equals',
  lt: 'less_than',
  lte: 'less_than_equal',
};

const NEGATIVE_OPS: Partial<Record<FilterOperatorId, string>> = {
  isNot: 'not_equals',
  none: 'not_in',
  notContains: 'not_like',
};

export function needsValue(operator: FilterOperatorId): boolean {
  return !VALUELESS.has(operator);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;

  return value !== undefined && value !== null && value !== '';
}

const isTrue = (value: unknown) => value === true || value === 'true';

const isFalse = (value: unknown) => value === false || value === 'false';

/** A `YYYY-MM-DD` day as the ISO time of its local midnight, `days` later. */
export function dayStart(day: string, days = 0): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);

  if (!match) return undefined;

  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days).toISOString();
}

/** The local `YYYY-MM-DD` day of an ISO time. */
export function localDay(value: unknown, days = 0): string | undefined {
  if (typeof value !== 'string') return undefined;
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return undefined;
  date.setDate(date.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dateWhere(field: string, operator: FilterOperatorId, day: string): Where | undefined {
  const start = dayStart(day);
  const next = dayStart(day, 1);

  if (!start || !next) return undefined;
  const end = new Date(new Date(next).getTime() - 1).toISOString();

  switch (operator) {
    case 'after':
      return { [field]: { greater_than: end } };
    case 'before':
      return { [field]: { less_than: start } };
    case 'on':
      return { [field]: { greater_than_equal: start, less_than: next } };
    case 'onOrAfter':
      return { [field]: { greater_than_equal: start } };
    case 'onOrBefore':
      return { [field]: { less_than_equal: end } };
    default:
      return undefined;
  }
}

/** A row as a Payload condition, or undefined while it has no field or no value. */
export function rowWhere(row: FilterRow, kind: FilterKind | undefined): Where | undefined {
  if (row.raw) return row.raw;
  if (!row.field || !kind) return undefined;

  const { field, operator, value } = row;

  if (operator === 'empty') return { [field]: { exists: false } };
  if (operator === 'notEmpty') return { [field]: { exists: true } };
  if (operator === 'checked') return { [field]: { equals: true } };
  if (operator === 'unchecked') {
    return { or: [{ [field]: { not_equals: true } }, { [field]: { exists: false } }] };
  }

  if (!hasValue(value)) return undefined;

  if (kind === 'date' && typeof value === 'string') return dateWhere(field, operator, value);

  const typed = kind === 'number' ? Number(value) : value;

  if (kind === 'number' && Number.isNaN(typed)) return undefined;

  const negative = NEGATIVE_OPS[operator];

  if (negative) {
    return { or: [{ [field]: { [negative]: typed } }, { [field]: { exists: false } }] };
  }

  const payloadOp = PAYLOAD_OPS[operator];

  return payloadOp ? { [field]: { [payloadOp]: typed } } : undefined;
}

/** The filters as the list's `where`, or undefined when no row is complete. */
export function stateWhere(
  state: FilterState,
  kindOf: (field: string) => FilterKind | undefined,
): Where | undefined {
  const conditions = state.rows
    .map((row) => rowWhere(row, kindOf(row.field)))
    .filter((where): where is Where => where !== undefined);

  return conditions.length ? { [state.conjunction]: conditions } : undefined;
}

const OPS_BY_PAYLOAD = Object.fromEntries(
  Object.entries(PAYLOAD_OPS).map(([id, payloadOp]) => [payloadOp, id as FilterOperatorId]),
);

const NEGATIVE_BY_PAYLOAD = Object.fromEntries(
  Object.entries(NEGATIVE_OPS).map(([id, payloadOp]) => [payloadOp, id as FilterOperatorId]),
);

function single(where: unknown): [string, Record<string, unknown>] | undefined {
  if (!isRecord(where)) return undefined;
  const keys = Object.keys(where);

  if (keys.length !== 1 || keys[0] === 'and' || keys[0] === 'or') return undefined;
  const condition = where[keys[0]];

  return isRecord(condition) ? [keys[0], condition] : undefined;
}

const DATE_OPS: Record<string, FilterOperatorId> = {
  greater_than: 'after',
  greater_than_equal: 'onOrAfter',
  less_than: 'before',
  less_than_equal: 'onOrBefore',
};

function dateRow(field: string, condition: Record<string, unknown>): FilterRow | undefined {
  const keys = Object.keys(condition).sort().join(',');

  if (keys === 'greater_than_equal,less_than') {
    const day = localDay(condition.greater_than_equal);

    return day && localDay(condition.less_than) === localDay(condition.greater_than_equal, 1)
      ? { field, operator: 'on', value: day }
      : undefined;
  }

  const [payloadOp, value] = Object.entries(condition)[0] ?? [];
  const operator = payloadOp && keys === payloadOp ? DATE_OPS[payloadOp] : undefined;
  const day = localDay(value);

  if (operator && day) return { field, operator, value: day };
  if (payloadOp === 'exists' && keys === 'exists') {
    return { field, operator: isFalse(value) ? 'empty' : 'notEmpty' };
  }

  return undefined;
}

function fitRow(
  row: FilterRow,
  kindOf: (field: string) => FilterKind | undefined,
): FilterRow | undefined {
  const kind = kindOf(row.field);

  return kind && OPERATORS[kind].some(({ id }) => id === row.operator) ? row : undefined;
}

function conditionRow(
  where: unknown,
  kindOf: (field: string) => FilterKind | undefined,
): FilterRow | undefined {
  if (isRecord(where) && Object.keys(where).length === 1) {
    const group = where.and ?? where.or;

    if (Array.isArray(group) && group.length === 1) return conditionRow(group[0], kindOf);
  }

  if (isRecord(where) && Array.isArray(where.or) && where.or.length === 2) {
    const [first, second] = where.or.map(single);

    if (first && second && first[0] === second[0] && isFalse(second[1].exists)) {
      const [field, condition] = first;
      const [payloadOp, value] = Object.entries(condition)[0] ?? [];

      if (payloadOp === 'not_equals' && isTrue(value) && kindOf(field) === 'checkbox') {
        return { field, operator: 'unchecked' as const };
      }

      const operator = payloadOp ? NEGATIVE_BY_PAYLOAD[payloadOp] : undefined;

      if (operator && Object.keys(condition).length === 1) {
        return fitRow({ field, operator, value }, kindOf);
      }
    }

    return undefined;
  }

  const found = single(where);

  if (!found) return undefined;
  const [field, condition] = found;
  const kind = kindOf(field);

  if (kind === 'date') return dateRow(field, condition);

  const entries = Object.entries(condition);

  if (entries.length !== 1) return undefined;
  const [payloadOp, value] = entries[0];

  if (payloadOp === 'exists') {
    return fitRow({ field, operator: isFalse(value) ? 'empty' : 'notEmpty' }, kindOf);
  }

  if (kind === 'checkbox' && payloadOp === 'equals' && isTrue(value)) {
    return { field, operator: 'checked' as const };
  }

  const operator = OPS_BY_PAYLOAD[payloadOp];

  return operator ? fitRow({ field, operator, value }, kindOf) : undefined;
}

function rowsOf(items: unknown[], kindOf: (field: string) => FilterKind | undefined): FilterRow[] {
  return items.map(
    (item): FilterRow =>
      conditionRow(item, kindOf) ?? { field: '', operator: 'is', raw: item as Where },
  );
}

/**
 * The list's `where` as filter rows. Reads the builder's own shape, a bare condition, and Payload's
 * `or` of `and` groups when it is one group or one condition per group. A condition it can't show
 * as a row is kept as a `raw` row and written back unchanged.
 */
export function whereState(
  where: unknown,
  kindOf: (field: string) => FilterKind | undefined,
): FilterState {
  if (!isRecord(where) || !Object.keys(where).length) return { conjunction: 'and', rows: [] };

  const keys = Object.keys(where);

  if (keys.length === 1 && Array.isArray(where.or)) {
    const groups = where.or as unknown[];
    const ands = groups.map((group) =>
      isRecord(group) && Object.keys(group).length === 1 && Array.isArray(group.and)
        ? (group.and as unknown[])
        : undefined,
    );

    const groupsOk = ands.filter((group): group is unknown[] => group !== undefined);

    if (groupsOk.length === ands.length) {
      if (groupsOk.length === 1) return { conjunction: 'and', rows: rowsOf(groupsOk[0], kindOf) };
      if (groupsOk.every((group) => group.length === 1)) {
        return {
          conjunction: 'or',
          rows: rowsOf(
            groupsOk.map((group) => group[0]),
            kindOf,
          ),
        };
      }
    }

    if (conditionRow(where, kindOf)) return { conjunction: 'and', rows: rowsOf([where], kindOf) };

    return { conjunction: 'or', rows: rowsOf(groups, kindOf) };
  }

  if (keys.length === 1 && Array.isArray(where.and)) {
    return { conjunction: 'and', rows: rowsOf(where.and as unknown[], kindOf) };
  }

  return { conjunction: 'and', rows: rowsOf([where], kindOf) };
}

/** A new row on `field` with its kind's first operator. */
export function newRow(field: string, kind: FilterKind | undefined): FilterRow {
  return { field, operator: kind ? OPERATORS[kind][0].id : 'is' };
}

/** A row moved to another field: the operator stays when the new kind has it, the value is cleared. */
export function changeField(
  row: FilterRow,
  field: string,
  kind: FilterKind | undefined,
): FilterRow {
  const keep = kind && OPERATORS[kind].some(({ id }) => id === row.operator);

  return { field, operator: keep ? row.operator : newRow(field, kind).operator };
}

/** A row with another operator: a list value becomes one value and back, as the operator needs. */
export function changeOperator(row: FilterRow, operator: FilterOperatorId): FilterRow {
  const { value } = row;
  const next = MULTI.has(operator)
    ? Array.isArray(value)
      ? value
      : hasValue(value)
        ? [value]
        : undefined
    : Array.isArray(value)
      ? value[0]
      : value;

  return {
    field: row.field,
    operator,
    ...(needsValue(operator) && hasValue(next) ? { value: next } : {}),
  };
}

/** How many filters are active: the complete rows of the list's `where`. */
export function countFilters(
  where: unknown,
  kindOf: (field: string) => FilterKind | undefined,
): number {
  return whereState(where, kindOf).rows.reduce((total, row) => {
    if (row.raw) return total + leafCount(row.raw);

    return rowWhere(row, kindOf(row.field)) ? total + 1 : total;
  }, 0);
}

function leafCount(where: unknown): number {
  if (!isRecord(where)) return 0;

  return Object.entries(where).reduce((total, [key, value]) => {
    if ((key === 'and' || key === 'or') && Array.isArray(value)) {
      return total + value.reduce((sum: number, item) => sum + leafCount(item), 0);
    }

    return total + (isRecord(value) ? Math.max(Object.keys(value).length, 1) : 1);
  }, 0);
}
