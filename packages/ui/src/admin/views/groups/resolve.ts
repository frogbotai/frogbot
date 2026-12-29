import { getTranslation } from '@payloadcms/translations';
import { formatDate } from '@payloadcms/ui/shared';
import { GROUP_BY_FIELD_TYPES, type OptionColor } from 'frogbot';
import { avatarSelect } from 'frogbot/fields';
import type { Field, PayloadRequest, PopulateType, SelectIncludeType, Where } from 'payload';
import { fieldIsVirtual, flattenTopLevelFields } from 'payload/shared';

import type { BoardColumnUser } from '../../../board/ColumnHeader.js';
import { resolveUserAvatar } from '../../../components/resolve-user-avatar.js';
import { formatRecordDate, readDateSettings } from '../../fields/formatRecordDate.js';
import { getOptionColor } from '../../fields/optionColor.js';
import { readTimeZoneCookie, viewerTimeZone } from '../../fields/ViewerTime/zone.js';
import { getPath, toCellData } from '../cells.js';
import { getGroupKey } from './keys.js';

/**
 * One group of a list or one board column: its key, label, option colour and stored value.
 * `kind` says what the value is: an `option` of a select, radio or checkbox, a `user` (with the
 * person's name and picture for an avatar), or another `relation`.
 */
export type ResolvedGroup = {
  color?: OptionColor;
  key: string;
  kind?: 'option' | 'relation' | 'user';
  label: string;
  user?: BoardColumnUser;
  value: unknown;
};

/**
 * What a view groups by: the query's `groupBy` whenever it has that key, so an empty one ungroups,
 * else the configured one. A leading `-` sorts the groups in descending order.
 */
export function resolveGroupBy({
  configuredGroupBy,
  query,
}: {
  configuredGroupBy?: string;
  query: Record<string, unknown>;
}): string {
  if (!Object.hasOwn(query, 'groupBy')) return configuredGroupBy ?? '';

  return typeof query.groupBy === 'string' ? query.groupBy : '';
}

/** The field path in a `groupBy` value, without its direction; `undefined` when it names none. */
export function groupByPath(groupBy: string): string | undefined {
  return groupBy.replace(/^-/, '') || undefined;
}

function isGroupable(field: Field): boolean {
  if ('access' in field && field.access?.read) return false;
  if ('hidden' in field && field.hidden === true) return false;

  return !fieldIsVirtual(field);
}

/**
 * The field at a dot path when a view can group by it, or `undefined`. Fields behind a read
 * access function, hidden or virtual fields, and polymorphic relationships are left to Payload's
 * own grouping, because their groups can't be counted.
 */
export function resolveGroupField(fields: Field[], path: string): Field | undefined {
  const [name, ...rest] = path.split('.');
  const field = (flattenTopLevelFields(fields) as Field[]).find(
    (candidate) => 'name' in candidate && candidate.name === name,
  );

  if (!field || !isGroupable(field)) return undefined;
  if (rest.length === 0) {
    if ('relationTo' in field && Array.isArray(field.relationTo)) return undefined;

    return GROUP_BY_FIELD_TYPES.includes(field.type) ? field : undefined;
  }

  if (!('fields' in field) || !Array.isArray(field.fields)) return undefined;

  return resolveGroupField(field.fields, rest.join('.'));
}

function dateLabel({
  field,
  path,
  req,
  row,
  value,
}: {
  field: Field;
  path: string;
  req: PayloadRequest;
  row?: unknown;
  value: unknown;
}): string {
  const { admin } = req.payload.config;

  const text =
    field.type === 'date'
      ? formatRecordDate(value, {
          dateFNS: req.i18n.dateFNS,
          dateFormat: readDateSettings(admin).dateFormat,
          field: { ...field, accessor: path },
          locale: req.i18n.language,
          now: Date.now(),
          row,
          timeZone: viewerTimeZone({
            cookie: readTimeZoneCookie(req.headers?.get('cookie') ?? ''),
            defaultTimezone: admin.timezones?.defaultTimezone,
          }),
        })?.text
      : undefined;

  return text || formatDate({ date: String(value), i18n: req.i18n, pattern: admin.dateFormat });
}

/** Whether a field's groups are its options, shown even when empty, rather than the values present. */
export function hasFixedGroups(field: Field): boolean {
  return field.type === 'select' || field.type === 'radio' || field.type === 'checkbox';
}

function optionGroups(field: Field, req: PayloadRequest): ResolvedGroup[] | undefined {
  if (field.type === 'checkbox') {
    return [true, false].map((value) => ({
      key: getGroupKey(value),
      kind: 'option' as const,
      label: req.i18n.t(value ? 'general:true' : 'general:false'),
      value,
    }));
  }

  if (field.type !== 'select' && field.type !== 'radio') return undefined;

  return field.options.map((option) => {
    const label = typeof option === 'string' ? option : getTranslation(option.label, req.i18n);
    const value = typeof option === 'string' ? option : option.value;
    const group: ResolvedGroup = {
      key: getGroupKey(value),
      kind: 'option',
      label: typeof label === 'string' ? label : value,
      value,
    };

    const color = getOptionColor({ field, value: group.value });

    return color ? { color, ...group } : group;
  });
}

/** A `select` that reads one dot path, and its `_tz` sibling with `zone`. */
export function selectPath(path: string, { zone }: { zone?: boolean } = {}): SelectIncludeType {
  const [first, ...rest] = path.split('.');

  if (rest.length) return { [first]: selectPath(rest.join('.'), { zone }) };

  return zone ? { [first]: true, [`${first}_tz`]: true } : { [first]: true };
}

function compareValues(a: unknown, b: unknown): number {
  const left = toCellData(a);
  const right = toCellData(b);

  if (typeof left === 'number' && typeof right === 'number') return left - right;

  const [x, y] = [String(left), String(right)];

  return x < y ? -1 : x > y ? 1 : 0;
}

type GroupValue = {
  row?: Record<string, unknown>;
  value: unknown;
};

async function findGroupValues({
  collectionSlug,
  depth = 0,
  draft,
  path,
  populate,
  req,
  where,
  zone,
}: {
  collectionSlug: string;
  depth?: number;
  draft?: boolean;
  path: string;
  populate?: PopulateType;
  req: PayloadRequest;
  where?: Where;
  zone?: boolean;
}): Promise<GroupValue[]> {
  if (!draft && !zone) {
    const result = await req.payload.findDistinct({
      collection: collectionSlug,
      depth,
      field: path,
      overrideAccess: false,
      populate,
      req,
      ...(where ? { where } : {}),
    });

    return (result.values ?? []).map((entry) => ({ value: entry[path] }));
  }

  const { docs } = await req.payload.find({
    collection: collectionSlug,
    depth,
    draft,
    overrideAccess: false,
    pagination: false,
    populate,
    req,
    select: selectPath(path, { zone }),
    ...(where ? { where } : {}),
  });

  const values = new Map<string, GroupValue>();

  for (const row of docs as Record<string, unknown>[]) {
    const stored = getPath(row, path);

    for (const value of Array.isArray(stored) ? stored : [stored]) {
      const key = getGroupKey(toCellData(value));
      if (!values.has(key)) values.set(key, { row, value });
    }
  }

  return [...values.values()].sort((a, b) => compareValues(a.value, b.value));
}

/**
 * The groups a field splits records into, "No value" aside. Select, radio and checkbox fields
 * give every option in its declared order; other fields give the values present under `where`.
 */
export async function resolveGroups({
  collectionSlug,
  draft,
  field,
  path,
  req,
  where,
}: {
  collectionSlug: string;
  /**
   * Read values from each record's latest draft, as a list's rows do on a drafts collection.
   * Payload's `findDistinct` reads published data only.
   */
  draft?: boolean;
  field: Field;
  path: string;
  req: PayloadRequest;
  where?: Where;
}): Promise<ResolvedGroup[]> {
  const options = optionGroups(field, req);
  if (options) return options;

  let populate: Record<string, Record<string, true>> | undefined;
  if (field.type === 'relationship' || field.type === 'upload') {
    const relationTo = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];

    populate = Object.fromEntries(
      relationTo.map((slug) => {
        const related = req.payload.config.collections.find(
          ({ slug: candidate }) => candidate === slug,
        );

        const title: Record<string, true> = { [related?.admin.useAsTitle ?? 'id']: true };

        if (slug !== req.payload.config.admin.user) return [slug, title];

        const picture = avatarSelect(related?.fields).map((name) => [name, true] as const);

        return [slug, { ...title, email: true, ...Object.fromEntries(picture) }];
      }),
    );
  }

  const values = await findGroupValues({
    collectionSlug,
    depth: 1,
    draft,
    path,
    populate,
    req,
    where,
    zone: field.type === 'date' && Boolean(field.timezone),
  });

  return values.flatMap(({ row, value: populated }) => {
    const value = toCellData(populated);
    if (value === null || value === undefined) return [];
    let label: string;
    let person: Pick<ResolvedGroup, 'kind' | 'user'> = {};
    if (field.type === 'relationship' || field.type === 'upload') {
      const relationship = populated as {
        id?: unknown;
        relationTo?: string;
        value?: Record<string, unknown>;
      };

      const document: Record<string, unknown> | undefined = relationship?.relationTo
        ? relationship.value
        : relationship;

      const relationTo = relationship?.relationTo ?? (field.relationTo as string);
      const related = req.payload.config.collections.find(({ slug }) => slug === relationTo);
      label = String(document?.[related?.admin.useAsTitle ?? 'id'] ?? value);

      person =
        relationTo === req.payload.config.admin.user
          ? {
              kind: 'user',
              user: {
                ...resolveUserAvatar({
                  avatar: req.payload.config.admin.avatar,
                  user: { ...document, id: value },
                }),
                id: value as number | string,
                name: label,
              },
            }
          : { kind: 'relation' };
    } else if (field.type === 'date') {
      label = dateLabel({ field, path, req, row, value });
    } else {
      label = String(value);
    }

    return [{ key: getGroupKey(value), label, value, ...person }];
  });
}

/**
 * Groups for stored values of a select or radio field that are no longer among its options, so
 * their records still show in the list. Labelled with the raw value.
 */
export async function resolveStrayGroups({
  collectionSlug,
  draft,
  field,
  path,
  req,
  where,
}: {
  collectionSlug: string;
  /**
   * Read values from each record's latest draft, as a list's rows do on a drafts collection.
   * Payload's `findDistinct` reads published data only.
   */
  draft?: boolean;
  field: Field;
  path: string;
  req: PayloadRequest;
  where?: Where;
}): Promise<ResolvedGroup[]> {
  if (field.type !== 'select' && field.type !== 'radio') return [];

  const options = new Set(
    field.options.map((option) => getGroupKey(typeof option === 'string' ? option : option.value)),
  );

  const values = await findGroupValues({ collectionSlug, draft, path, req, where });

  return values.flatMap(({ value: stored }) => {
    const value = toCellData(stored);
    if (value === null || value === undefined || options.has(getGroupKey(value))) return [];

    return [{ key: getGroupKey(value), label: String(value), value }];
  });
}
