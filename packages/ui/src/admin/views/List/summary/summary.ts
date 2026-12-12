import type { I18nClient } from '@payloadcms/translations';
import type { SummaryOperation } from 'frogbot';
import { type DurationFormat, formatDuration, formatMoney, formatPercent } from 'frogbot/fields';
import type { ClientField, Where } from 'payload';

import {
  formatRecordDate,
  type RecordDateContext,
  type RecordDateField,
} from '../../../fields/formatRecordDate.js';
import { getFieldKind } from '../../../fields/kind.js';
import { getPath } from '../../cells.js';
import { getGroupKey, getGroupValueKey } from '../../groups/keys.js';

/** A column the footer can total: number columns take every operation, dates their extremes. */
export type SummaryColumn = {
  kind: 'date' | 'number' | 'other';
  operations: readonly SummaryOperation[];
};

/** A saved choice per column; `none` hides a total the view config sets. */
export type SummaryChoice = 'none' | SummaryOperation;

export type SummaryChoices = Record<string, SummaryChoice>;

const choices = new Set<string>(['none', 'count', 'sum', 'avg', 'min', 'max']);

/** A record's own value for a column path, so a column named `constructor` reads nothing inherited. */
export function getOwn<T>(record: Record<string, T> | undefined, path: string): T | undefined {
  return record && Object.hasOwn(record, path) ? record[path] : undefined;
}

/** The `summary` of a stored view preference, keeping only well-formed choices. */
export function readSummaryChoices(preference: unknown): SummaryChoices {
  const summary: unknown =
    preference && typeof preference === 'object'
      ? (preference as { summary?: unknown }).summary
      : undefined;

  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) return {};

  return Object.fromEntries(
    Object.entries(summary).filter(
      (entry): entry is [string, SummaryChoice] =>
        typeof entry[1] === 'string' && choices.has(entry[1]),
    ),
  );
}

/** Each column's total: the user's saved choice if the column takes it, else the view's default. */
export function resolveSummary({
  columns,
  defaults = {},
  saved,
}: {
  columns: Record<string, SummaryColumn>;
  defaults?: Record<string, SummaryOperation>;
  saved: SummaryChoices;
}): Record<string, SummaryOperation> {
  const resolved: Record<string, SummaryOperation> = {};

  const fits = (choice: SummaryChoice | undefined, column: SummaryColumn) =>
    choice === 'none' || (choice !== undefined && column.operations.includes(choice));

  for (const [path, column] of Object.entries(columns)) {
    const own = getOwn(saved, path);
    const choice = fits(own, column) ? own : getOwn(defaults, path);

    if (choice && choice !== 'none' && column.operations.includes(choice)) resolved[path] = choice;
  }

  return resolved;
}

export type SummaryRequest = {
  draft: true;
  groupBy?: string;
  limit?: number;
  locale?: string;
  values: Record<string, { count: true } | Partial<Record<SummaryOperation, string>>>;
  where?: Where;
};

/** One aggregate body for every visible column with a total, or `undefined` when none has one. */
export function buildSummaryRequest({
  locale,
  paths,
  summary,
  where,
}: {
  /** The admin's content locale, so localized fields total in the language the list shows. */
  locale?: string;
  paths: string[];
  summary: Record<string, SummaryOperation>;
  where: undefined | Where;
}): SummaryRequest | undefined {
  const values: SummaryRequest['values'] = {};

  for (const path of paths) {
    const operation = getOwn(summary, path);

    if (operation) values[path] = operation === 'count' ? { count: true } : { [operation]: path };
  }

  if (!Object.keys(values).length) return undefined;

  const hasWhere = where && Object.keys(where).length > 0;

  return {
    draft: true,
    ...(locale ? { locale } : {}),
    values,
    ...(hasWhere ? { where } : {}),
  };
}

export function getSummaryLabel(operation: SummaryOperation, kind: SummaryColumn['kind']): string {
  switch (operation) {
    case 'count':
      return 'Count';
    case 'sum':
      return 'Sum';
    case 'avg':
      return 'Average';
    case 'min':
      return kind === 'date' ? 'Earliest' : 'Min';
    case 'max':
      return kind === 'date' ? 'Latest' : 'Max';
  }
}

/** A total as its column's cells show values; empty for no value, so `0` stays distinct from none. */
export function formatSummary({
  dates,
  field,
  i18n,
  kind,
  operation,
  value,
}: {
  /** The viewer's date context, for date extremes, written as the column's cells write them. */
  dates: RecordDateContext;
  field?: ClientField;
  i18n: I18nClient;
  kind: SummaryColumn['kind'];
  operation: SummaryOperation;
  value: unknown;
}): string {
  if (value === null || value === undefined || value === '') return '';

  const locale = i18n.language;

  if (operation === 'count') {
    return typeof value === 'number' ? new Intl.NumberFormat(locale).format(value) : '';
  }

  if (kind === 'date') {
    const dateField: RecordDateField =
      field?.type === 'date' ? (field as RecordDateField) : { type: 'date' };

    return formatRecordDate(value, { ...dates, field: dateField })?.text ?? '';
  }

  if (typeof value !== 'number' || !Number.isFinite(value)) return '';

  const fieldKind = field ? getFieldKind(field) : undefined;

  if (fieldKind?.type === 'money') {
    return formatMoney({
      currency: fieldKind.currency as string | undefined,
      locale,
      precision: fieldKind.precision as 'auto' | number | undefined,
      value,
    });
  }

  if (fieldKind?.type === 'duration') {
    return formatDuration({ format: fieldKind.format as DurationFormat | undefined, value });
  }

  if (fieldKind?.type === 'percent') {
    return formatPercent({ locale, precision: fieldKind.precision as number | undefined, value });
  }

  return new Intl.NumberFormat(locale).format(value);
}

/** Groups past this many show "—" instead of a subtotal. */
export const SUBTOTAL_GROUP_CAP = 50;

const SUBTOTAL_PREFIX = 'v:';

/**
 * The footer's body grouped by the list's group field, one row more than the cap. Values are
 * renamed `v:<path>`, because the aggregate refuses a value named like a groupBy path and a
 * column can total the field the list groups by; `readSubtotals` maps them back.
 */
export function buildSubtotalRequest(body: SummaryRequest, groupBy: string): SummaryRequest {
  return {
    ...body,
    groupBy,
    limit: SUBTOTAL_GROUP_CAP + 1,
    values: Object.fromEntries(
      Object.entries(body.values).map(([path, value]) => [`${SUBTOTAL_PREFIX}${path}`, value]),
    ),
  };
}

/**
 * Each group's totals from `buildSubtotalRequest`, keyed like the list's groups (`getGroupKey`)
 * and by column path, or `tooMany` when the request found more groups than the cap.
 */
export function readSubtotals(
  rows: { group?: Record<string, unknown>; values?: Record<string, unknown> }[] | undefined,
  groupBy: string,
): { byGroup: Map<string, Record<string, unknown>>; tooMany: boolean } | undefined {
  if (!rows) return undefined;

  const byGroup = new Map<string, Record<string, unknown>>();

  for (const { group = {}, values = {} } of rows) {
    const value = Object.hasOwn(group, groupBy) ? group[groupBy] : getPath(group, groupBy);
    const key = getGroupValueKey(value) || getGroupKey(null);
    const totals: Record<string, unknown> = {};

    for (const [name, total] of Object.entries(values)) {
      if (name.startsWith(SUBTOTAL_PREFIX)) totals[name.slice(SUBTOTAL_PREFIX.length)] = total;
    }

    byGroup.set(key, totals);
  }

  return { byGroup, tooMany: rows.length > SUBTOTAL_GROUP_CAP };
}
