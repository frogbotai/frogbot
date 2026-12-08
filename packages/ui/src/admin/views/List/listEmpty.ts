import { getTranslation, type I18nClient } from '@payloadcms/translations';
import type { PayloadRequest, SanitizedCollectionConfig, Where } from 'payload';

import type { ViewEmptyReason } from '../states/ViewStates.js';
import { resolveFieldAtPath } from './cellEdit/fieldPath.js';

/** Why an empty list is empty, worked out on the server, for its empty state. */
export type ListEmpty = {
  /** The person's own filters in words, such as `Status is Done`. */
  filters?: string[];
  reason: ViewEmptyReason;
  search?: string;
  /** The view's own filter in words, when it alone hides every record. */
  viewFilters?: string[];
};

type Condition = { operator: string; path: string; value: unknown };

type LabelledField = {
  hasMany?: boolean;
  label?: unknown;
  name?: string;
  options?: Array<string | { label: unknown; value: string }>;
  relationTo?: string | string[];
  type: string;
};

const OPERATORS: Record<string, string> = {
  contains: 'contains',
  equals: 'is',
  exists: 'is',
  greater_than: '>',
  greater_than_equal: '≥',
  in: 'is any of',
  less_than: '<',
  less_than_equal: '≤',
  like: 'contains',
  not_equals: 'is not',
  not_in: 'is none of',
  not_like: "doesn't contain",
};

const DATE_OPERATORS: Record<string, string> = {
  greater_than: 'is after',
  greater_than_equal: 'is on or after',
  less_than: 'is before',
  less_than_equal: 'is on or before',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function conditionsOf(where: unknown): Condition[][] {
  if (!isRecord(where)) return [];

  const groups: Condition[][] = [];
  const own: Condition[] = [];

  for (const [key, value] of Object.entries(where)) {
    if ((key === 'and' || key === 'or') && Array.isArray(value)) {
      const parts = value.flatMap((item) => conditionsOf(item));

      if (key === 'and') own.push(...parts.flat());
      else groups.push(...parts);

      continue;
    }

    if (!isRecord(value)) continue;

    for (const [operator, operand] of Object.entries(value)) {
      own.push({ operator, path: key, value: operand });
    }
  }

  return own.length ? [own, ...groups] : groups;
}

/** Whether a `where` holds at least one condition, so it filters something. */
export function hasConditions(where: unknown): boolean {
  return conditionsOf(where).some((group) => group.length > 0);
}

/** The field paths a `where` filters on, in order, each once. */
export function wherePaths(where: unknown): string[] {
  return [...new Set(conditionsOf(where).flatMap((group) => group.map(({ path }) => path)))];
}

function fieldLabel(field: LabelledField | undefined, path: string, i18n: I18nClient): string {
  const label = field?.label;

  if (typeof label === 'string' || isRecord(label)) {
    return getTranslation(label as Record<string, string> | string, i18n);
  }

  const name = path.split('.').at(-1) ?? path;

  return name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (char) => char.toUpperCase());
}

/** A field's label at a dot path, as the list's column header shows it. */
export function fieldLabelAt(
  collectionConfig: Pick<SanitizedCollectionConfig, 'fields'>,
  path: string,
  i18n: I18nClient,
): string {
  const field = resolveFieldAtPath(collectionConfig.fields, path)?.field as
    LabelledField | undefined;

  return fieldLabel(field, path, i18n);
}

async function relatedTitles(
  field: LabelledField,
  ids: unknown[],
  req: PayloadRequest,
): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const relationTo = typeof field.relationTo === 'string' ? field.relationTo : undefined;
  const related = relationTo ? req.payload.collections[relationTo]?.config : undefined;
  const useAsTitle = related?.admin.useAsTitle;

  if (!related || !useAsTitle || ids.length === 0) return titles;

  if (req.user && req.user.collection === related.slug) titles.set(String(req.user.id), 'me');

  const { docs } = await req.payload.find({
    collection: related.slug,
    depth: 0,
    limit: ids.length,
    overrideAccess: false,
    pagination: false,
    req,
    select: { [useAsTitle]: true },
    where: { id: { in: ids } },
  });

  for (const doc of docs as Record<string, unknown>[]) {
    if (!titles.has(String(doc.id))) titles.set(String(doc.id), String(doc[useAsTitle] ?? doc.id));
  }

  return titles;
}

function optionLabel(field: LabelledField, value: unknown, req: PayloadRequest): string {
  const option = field.options?.find(
    (item) => (typeof item === 'string' ? item : item.value) === value,
  );

  if (option === undefined || typeof option === 'string') return String(value);

  return getTranslation(option.label as Record<string, string> | string, req.i18n);
}

function dateLabel(value: unknown, req: PayloadRequest): string {
  const date = new Date(String(value));

  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat(req.i18n.language, { day: 'numeric', month: 'short' }).format(date);
}

async function describeCondition(
  { operator, path, value }: Condition,
  collectionConfig: SanitizedCollectionConfig,
  req: PayloadRequest,
): Promise<string> {
  const field = resolveFieldAtPath(collectionConfig.fields, path)?.field as
    LabelledField | undefined;

  const label = fieldLabel(field, path, req.i18n);

  if (operator === 'exists') {
    return `${label} ${value === false || value === 'false' ? 'is empty' : 'is not empty'}`;
  }

  if (field?.type === 'checkbox' && (operator === 'equals' || operator === 'not_equals')) {
    const checked = (value === true || value === 'true') === (operator === 'equals');

    return `${label} ${checked ? 'is checked' : 'is not checked'}`;
  }

  const values = Array.isArray(value)
    ? value
    : String(value).includes(',') && operator.endsWith('in')
      ? String(value).split(',')
      : [value];

  const words =
    field?.type === 'date'
      ? (DATE_OPERATORS[operator] ?? OPERATORS[operator] ?? operator)
      : (OPERATORS[operator] ?? operator);

  let shown: string[];

  if (field?.type === 'select' || field?.type === 'radio') {
    shown = values.map((item) => optionLabel(field, item, req));
  } else if (field?.type === 'relationship') {
    const titles = await relatedTitles(field, values, req);

    shown = values.map((item) => titles.get(String(item)) ?? String(item));
  } else if (field?.type === 'date') {
    shown = values.map((item) => dateLabel(item, req));
  } else {
    shown = values.map(String);
  }

  return `${label} ${words} ${shown.join(', ')}`;
}

/** A `where` in words, one entry per group of conditions that must all hold. */
export async function describeWhere(
  where: unknown,
  collectionConfig: SanitizedCollectionConfig,
  req: PayloadRequest,
): Promise<string[]> {
  const groups = conditionsOf(where).filter((group) => group.length > 0);
  const described = await Promise.all(
    groups.map(async (group) =>
      (
        await Promise.all(
          group.map((condition) => describeCondition(condition, collectionConfig, req)),
        )
      ).join(' and '),
    ),
  );

  return groups.length > 1 ? [described.join(' or ')] : described;
}

/**
 * Why a loaded list has no rows: a search, the person's own filters, the view's own filter
 * hiding records that exist, or no records at all. Counts the collection only for that last
 * question, so a list with rows never pays for it.
 */
export async function resolveListEmpty({
  collectionConfig,
  query,
  req,
  viewFilter,
}: {
  collectionConfig: SanitizedCollectionConfig;
  query: Record<string, unknown>;
  req: PayloadRequest;
  viewFilter?: Where;
}): Promise<ListEmpty> {
  const search = typeof query.search === 'string' ? query.search.trim() : '';

  if (search) return { reason: 'search', search };

  if (hasConditions(query.where)) {
    return { filters: await describeWhere(query.where, collectionConfig, req), reason: 'filters' };
  }

  if (!viewFilter || !hasConditions(viewFilter)) return { reason: 'none' };

  const { totalDocs } = await req.payload.count({
    collection: collectionConfig.slug,
    overrideAccess: false,
    req,
  });

  return totalDocs > 0
    ? { reason: 'filters', viewFilters: await describeWhere(viewFilter, collectionConfig, req) }
    : { reason: 'none' };
}
