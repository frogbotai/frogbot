import { getTranslation } from '@payloadcms/translations';
import type { FlattenedField, PayloadRequest } from 'payload';

import { groupBy } from '../utilities/groupBy.js';
import { isRecord } from '../utilities/isRecord.js';
import type { ChangedField } from './fields.js';

/** A related record, by its collection and id. */
export type Ref = { collection: string; id: number | string };

type Titles = Map<string, string>;

function refKey({ collection, id }: Ref): string {
  return `${collection}:${id}`;
}

function isId(value: unknown): value is number | string {
  return typeof value === 'string' || typeof value === 'number';
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function refsOf(field: FlattenedField, value: unknown): Ref[] {
  if (field.type !== 'relationship' && field.type !== 'upload') return [];

  return list(value).flatMap((item): Ref[] => {
    if (Array.isArray(field.relationTo)) {
      if (!isRecord(item) || typeof item.relationTo !== 'string') return [];

      const inner = isRecord(item.value) ? item.value.id : item.value;

      return isId(inner) ? [{ collection: item.relationTo, id: inner }] : [];
    }

    const id = isRecord(item) ? item.id : item;

    return isId(id) ? [{ collection: field.relationTo, id }] : [];
  });
}

async function readTitles({
  req,
  overrideAccess,
  refs,
}: {
  req: PayloadRequest;
  overrideAccess: boolean;
  refs: Ref[];
}): Promise<Titles> {
  const titles: Titles = new Map();
  const byCollection = groupBy(refs, ({ collection }) => collection);

  for (const [collection, ofCollection] of byCollection) {
    const config = req.payload.collections[collection]?.config;

    if (!config) continue;

    const useAsTitle = config.admin.useAsTitle ?? 'id';
    const { docs } = await req.payload
      .find({
        collection,
        where: { id: { in: [...new Set(ofCollection.map(({ id }) => id))] } },
        depth: 0,
        pagination: false,
        overrideAccess,
        req,
      })
      .catch(() => ({ docs: [] as Record<string, unknown>[] }));

    for (const doc of docs) {
      const title: unknown = doc[useAsTitle];

      if (isId(doc.id) && isId(title) && title !== '') {
        titles.set(refKey({ collection, id: doc.id }), String(title));
      }
    }
  }

  return titles;
}

function richText(value: unknown): string {
  if (Array.isArray(value)) return value.map(richText).filter(Boolean).join(' ');
  if (!isRecord(value)) return '';
  if (typeof value.text === 'string') return value.text;

  return richText(isRecord(value.root) ? value.root : value.children);
}

const dateStyles: Record<string, Intl.DateTimeFormatOptions> = {
  dayOnly: { dateStyle: 'medium' },
  dayAndTime: { dateStyle: 'medium', timeStyle: 'short' },
  timeOnly: { timeStyle: 'short' },
  monthOnly: { month: 'long', year: 'numeric' },
};

function date(field: FlattenedField, value: unknown, req: PayloadRequest): string {
  const parsed = new Date(String(value));

  if (Number.isNaN(parsed.getTime())) return String(value);

  const appearance =
    field.type === 'date' ? (field.admin?.date?.pickerAppearance ?? 'dayOnly') : 'dayOnly';

  return new Intl.DateTimeFormat(req.i18n.language, {
    ...(dateStyles[appearance] ?? dateStyles.dayOnly),
    timeZone: 'UTC',
  }).format(parsed);
}

function option(field: FlattenedField, value: unknown, req: PayloadRequest): string {
  const options = field.type === 'select' || field.type === 'radio' ? field.options : [];
  const match = options.find((candidate) =>
    typeof candidate === 'string' ? candidate === value : candidate.value === value,
  );

  if (!match || typeof match === 'string') return String(value);

  const label: unknown = getTranslation(match.label, req.i18n);

  return typeof label === 'string' ? label : String(value);
}

function titled(refs: Ref[], titles: Titles): string {
  return refs.map((ref) => titles.get(refKey(ref)) ?? String(ref.id)).join(', ');
}

function scalar(value: unknown): string {
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function display(
  field: FlattenedField,
  value: unknown,
  { req, titles }: { req: PayloadRequest; titles: Titles },
): string | null {
  if (value === null) return null;

  switch (field.type) {
    case 'date':
      return date(field, value, req);
    case 'select':
    case 'radio':
      return list(value)
        .map((item) => option(field, item, req))
        .join(', ');
    case 'checkbox':
      return req.i18n.t(value ? 'general:yes' : 'general:no');
    case 'relationship':
    case 'upload':
      return titled(refsOf(field, value), titles);
    case 'richText':
      return richText(value);
    case 'array':
    case 'blocks':
      return `${list(value).length} ${req.i18n.t('general:rows').toLowerCase()}`;
    case 'json':
    case 'code':
    case 'point':
      return typeof value === 'string' ? value : JSON.stringify(value);
    default:
      return Array.isArray(value) ? value.map(scalar).join(', ') : scalar(value);
  }
}

/** The records a relationship or upload field pointed to, before and after. */
export type FieldRelations = { before: Ref[]; after: Ref[] };

/**
 * A changed field as people see it: its label and display strings, `null` when empty. A
 * relationship or upload field also keeps the records it points to, so a later reader sees their
 * titles only while they may read them.
 */
export type DisplayedField = {
  path: string;
  label: string;
  before: string | null;
  after: string | null;
  relations?: FieldRelations;
};

/**
 * Formats changed fields by type, as the admin shows them: dates and select labels in the request's
 * language, relationships as their record's title, read with the request's access.
 */
export async function displayFields({
  req,
  overrideAccess,
  changed,
}: {
  req: PayloadRequest;
  overrideAccess: boolean;
  changed: ChangedField[];
}): Promise<DisplayedField[]> {
  const refs = changed.flatMap(({ field, before, after }) => [
    ...refsOf(field, before),
    ...refsOf(field, after),
  ]);

  const titles = refs.length ? await readTitles({ req, overrideAccess, refs }) : new Map();

  return changed.map(({ path, label, field, before, after }) => {
    const relations = { before: refsOf(field, before), after: refsOf(field, after) };

    return {
      path,
      label,
      before: display(field, before, { req, titles }),
      after: display(field, after, { req, titles }),
      ...(relations.before.length || relations.after.length ? { relations } : {}),
    };
  });
}

/**
 * Titles the records stored fields point to again, with the request's user's access: a record they
 * may not read shows as its id, as Payload shows it.
 */
export async function retitle<TField extends { before?: string | null; after?: string | null }>(
  req: PayloadRequest,
  fields: (TField & { relations?: FieldRelations })[],
): Promise<TField[]> {
  const refs = fields.flatMap(({ relations }) =>
    relations ? [...relations.before, ...relations.after] : [],
  );

  if (!refs.length) return fields;

  const titles = await readTitles({ req, overrideAccess: false, refs });

  return fields.map((field) => {
    const { relations } = field;

    if (!relations) return field;

    return {
      ...field,
      ...(relations.before.length ? { before: titled(relations.before, titles) } : {}),
      ...(relations.after.length ? { after: titled(relations.after, titles) } : {}),
    };
  });
}
