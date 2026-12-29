import { isDeepStrictEqual } from 'node:util';

import { getTranslation } from '@payloadcms/translations';
import type { FlattenedField, PayloadRequest, SanitizedCollectionConfig } from 'payload';

import { isRecord } from '../utilities/isRecord.js';

/** A field whose value differs between two copies of a record, with its raw values. */
export type ChangedField = {
  path: string;
  label: string;
  field: FlattenedField;
  /** `null` when the field was empty. */
  before: unknown;
  /** `null` when the field is empty, as when it was cleared. */
  after: unknown;
};

/** A field of a record, found by its dotted path. */
export type FieldAtPath = { field: FlattenedField; label: string; readable: boolean };

type FieldAccessArgs = {
  req: PayloadRequest;
  collection: SanitizedCollectionConfig;
  overrideAccess: boolean;
  id: number | string;
  doc: Record<string, unknown>;
};

const SYSTEM_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy']);

const AUTH_FIELDS = new Set([
  'sessions',
  'apiKey',
  'apiKeyIndex',
  'salt',
  'hash',
  'resetPasswordToken',
  'resetPasswordExpiration',
  'resetPasswordRequestedAt',
  '_verificationToken',
  'loginAttempts',
  'lockUntil',
]);

const NO_DATA = new Set(['ui', 'join']);

function isEmpty(value: unknown): boolean {
  return (
    value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)
  );
}

function shown(field: FlattenedField): field is FlattenedField & { name: string } {
  return (
    'name' in field &&
    !NO_DATA.has(field.type) &&
    !('hidden' in field && field.hidden === true) &&
    !('admin' in field && field.admin?.disabled === true)
  );
}

function ownField(name: string, collection: SanitizedCollectionConfig): boolean {
  return !SYSTEM_FIELDS.has(name) && !(collection.auth && AUTH_FIELDS.has(name));
}

function nested(field: FlattenedField): FlattenedField[] | undefined {
  return (field.type === 'group' || field.type === 'tab') && 'flattenedFields' in field
    ? field.flattenedFields
    : undefined;
}

function labelOf(field: FlattenedField & { name: string }, req: PayloadRequest): string {
  const label = 'label' in field ? field.label : undefined;

  return label ? getTranslation(label, req.i18n) : field.name;
}

async function readable(
  field: FlattenedField,
  siblingData: Record<string, unknown>,
  { req, collection, overrideAccess, id, doc }: FieldAccessArgs,
): Promise<boolean> {
  const read = 'access' in field ? field.access?.read : undefined;

  if (overrideAccess || !read) return true;

  try {
    return Boolean(await read({ id, collection, data: doc, doc, req, siblingData }));
  } catch {
    return false;
  }
}

const ROW_KEYS = new Set(['id', 'blockType', 'blockName']);

function rowFields(
  field: FlattenedField,
  row: Record<string, unknown>,
  req: PayloadRequest,
): FlattenedField[] | undefined {
  if (field.type === 'array') return field.flattenedFields;
  if (field.type !== 'blocks') return undefined;

  const block = field.blocks.find((candidate) =>
    typeof candidate === 'string' ? candidate === row.blockType : candidate.slug === row.blockType,
  );

  return typeof block === 'string'
    ? req.payload.blocks[block]?.flattenedFields
    : block?.flattenedFields;
}

async function visibleData(
  fields: FlattenedField[],
  data: Record<string, unknown>,
  args: FieldAccessArgs,
): Promise<Record<string, unknown>> {
  const visible: Record<string, unknown> = {};

  for (const key of ROW_KEYS) if (key in data) visible[key] = data[key];

  for (const field of fields) {
    if (!shown(field) || !(field.name in data) || !(await readable(field, data, args))) continue;

    visible[field.name] = await visibleValue(field, data[field.name], args);
  }

  return visible;
}

async function visibleValue(
  field: FlattenedField,
  value: unknown,
  args: FieldAccessArgs,
): Promise<unknown> {
  const children = nested(field);

  if (children) return isRecord(value) ? visibleData(children, value, args) : value;
  if (!Array.isArray(value) || (field.type !== 'array' && field.type !== 'blocks')) return value;

  return Promise.all(
    value.map((row: unknown) => {
      const fields = isRecord(row) ? rowFields(field, row, args.req) : undefined;

      return fields && isRecord(row) ? visibleData(fields, row, args) : row;
    }),
  );
}

/**
 * The fields whose value differs between `before` and `after`, as dotted paths into groups and
 * named tabs. Leaves out `id`, timestamps and authorship, keys that aren't fields (such as
 * `password`), an auth collection's own fields (such as `sessions`), hidden fields, fields the
 * admin never shows (`admin.disabled`), and, unless `overrideAccess`, fields the request's user may not read
 * in `after`, also inside array and blocks rows, whose values it compares without them.
 */
export async function changedFields(
  args: FieldAccessArgs & { before: Record<string, unknown>; after: Record<string, unknown> },
): Promise<ChangedField[]> {
  const changed: ChangedField[] = [];

  const walk = async (
    fields: FlattenedField[],
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    prefix: { path: string; label: string },
  ) => {
    for (const field of fields) {
      if (!shown(field) || (!prefix.path && !ownField(field.name, args.collection))) continue;
      if (!(await readable(field, after, args))) continue;

      const path = `${prefix.path}${field.name}`;
      const label = `${prefix.label}${labelOf(field, args.req)}`;
      const from = await visibleValue(field, before[field.name], args);
      const to = await visibleValue(field, after[field.name], args);
      const children = nested(field);

      if (children) {
        await walk(children, isRecord(from) ? from : {}, isRecord(to) ? to : {}, {
          path: `${path}.`,
          label: `${label} › `,
        });

        continue;
      }

      if ((isEmpty(from) && isEmpty(to)) || isDeepStrictEqual(from, to)) continue;

      changed.push({
        path,
        label,
        field,
        before: isEmpty(from) ? null : from,
        after: isEmpty(to) ? null : to,
      });
    }
  };

  await walk(args.collection.flattenedFields, args.before, args.after, { path: '', label: '' });

  return changed;
}

/**
 * The field at a dotted path and whether the request's user may read it in `doc`, or `undefined`
 * when the collection has no shown field there.
 */
export async function fieldAtPath(
  args: FieldAccessArgs & { path: string },
): Promise<FieldAtPath | undefined> {
  let fields = args.collection.flattenedFields;
  let siblingData: Record<string, unknown> = args.doc;
  let label = '';
  let canRead = true;
  const segments = args.path.split('.');

  for (const [index, segment] of segments.entries()) {
    const field = fields.find((candidate) => 'name' in candidate && candidate.name === segment);

    if (!field || !shown(field)) return undefined;

    canRead &&= await readable(field, siblingData, args);
    label = `${label}${labelOf(field, args.req)}`;

    if (index === segments.length - 1) return { field, label, readable: canRead };

    const children = nested(field);

    if (!children) return undefined;

    fields = children;
    label = `${label} › `;
    siblingData = isRecord(siblingData[segment]) ? siblingData[segment] : {};
  }

  return undefined;
}
