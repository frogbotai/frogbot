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

type WhereNode = Condition | { conjunction: 'and' | 'or'; parts: WhereNode[] };

function treeOf(where: unknown): WhereNode | undefined {
  if (!isRecord(where)) return undefined;

  const parts: WhereNode[] = [];

  for (const [key, value] of Object.entries(where)) {
    if ((key === 'and' || key === 'or') && Array.isArray(value)) {
      const children = value.map(treeOf).filter((node) => node !== undefined);

      if (children.length === 1) parts.push(children[0]);
      else if (children.length > 1) parts.push({ conjunction: key, parts: children });

      continue;
    }

    if (!isRecord(value)) continue;

    for (const [operator, operand] of Object.entries(value)) {
      parts.push({ operator, path: key, value: operand });
    }
  }

  if (parts.length === 0) return undefined;

  return parts.length === 1 ? parts[0] : { conjunction: 'and', parts };
}

function conditionsOf(node: WhereNode | undefined): Condition[] {
  if (!node) return [];

  return 'parts' in node ? node.parts.flatMap(conditionsOf) : [node];
}

/** Whether a `where` holds at least one condition, so it filters something. */
export function hasConditions(where: unknown): boolean {
  return treeOf(where) !== undefined;
}

/** The field paths a `where` filters on, in order, each once. */
export function wherePaths(where: unknown): string[] {
  return [...new Set(conditionsOf(treeOf(where)).map(({ path }) => path))];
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

type RelatedId = { id: unknown; relationTo?: string };

function relatedIdOf(value: unknown, field: LabelledField): RelatedId {
  if (isRecord(value) && typeof value.relationTo === 'string' && 'value' in value) {
    return { id: value.value, relationTo: value.relationTo };
  }

  return {
    id: value,
    relationTo: typeof field.relationTo === 'string' ? field.relationTo : undefined,
  };
}

async function relatedTitles(
  relationTo: string,
  ids: unknown[],
  req: PayloadRequest,
): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const related = req.payload.collections[relationTo]?.config;
  const useAsTitle = related?.admin.useAsTitle;

  if (!related) return titles;

  if (req.user && req.user.collection === related.slug) titles.set(String(req.user.id), 'me');

  if (!useAsTitle || ids.length === 0) return titles;

  try {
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
      const id = String(doc.id);

      if (!titles.has(id)) titles.set(id, String(doc[useAsTitle] ?? doc.id));
    }
  } catch {
    return titles;
  }

  return titles;
}

async function relationshipLabels(
  field: LabelledField,
  values: unknown[],
  req: PayloadRequest,
): Promise<string[]> {
  const refs = values.map((value) => relatedIdOf(value, field));
  const byCollection = new Map<string, unknown[]>();

  for (const { id, relationTo } of refs) {
    if (relationTo) byCollection.set(relationTo, [...(byCollection.get(relationTo) ?? []), id]);
  }

  const titles = new Map(
    await Promise.all(
      [...byCollection].map(
        async ([relationTo, ids]) =>
          [relationTo, await relatedTitles(relationTo, ids, req)] as const,
      ),
    ),
  );

  return refs.map(
    ({ id, relationTo }) => (relationTo && titles.get(relationTo)?.get(String(id))) || String(id),
  );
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
    shown = await relationshipLabels(field, values, req);
  } else if (field?.type === 'date') {
    shown = values.map((item) => dateLabel(item, req));
  } else {
    shown = values.map(String);
  }

  return `${label} ${words} ${shown.join(', ')}`;
}

async function describeNode(
  node: WhereNode,
  collectionConfig: SanitizedCollectionConfig,
  req: PayloadRequest,
  nested: boolean,
): Promise<string> {
  if (!('parts' in node)) return describeCondition(node, collectionConfig, req);

  const parts = await Promise.all(
    node.parts.map((part) => describeNode(part, collectionConfig, req, true)),
  );

  const text = parts.join(` ${node.conjunction} `);

  return nested ? `(${text})` : text;
}

/** A `where` in words, with parentheses where and/or groups nest; empty when it filters nothing. */
export async function describeWhere(
  where: unknown,
  collectionConfig: SanitizedCollectionConfig,
  req: PayloadRequest,
): Promise<string[]> {
  const tree = treeOf(where);

  return tree ? [await describeNode(tree, collectionConfig, req, false)] : [];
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
  const filters = hasConditions(query.where)
    ? await describeWhere(query.where, collectionConfig, req)
    : undefined;

  if (search) return { ...(filters ? { filters } : {}), reason: 'search', search };

  if (filters) return { filters, reason: 'filters' };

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
