import type {
  Condition,
  Field,
  PayloadRequest,
  SanitizedCollectionConfig,
  SanitizedCollectionPermission,
  Where,
} from 'payload';
import {
  fieldAffectsData,
  fieldHasSubFields,
  fieldIsVirtual,
  flattenTopLevelFields,
  tabHasName,
} from 'payload/shared';

import { canCreateField, collectRequired } from '../Board/inlineAdd.js';
import { getPath, setPath } from '../cells.js';
import { newRecordData, type WhereDefaultField } from '../groups/whereDefaults.js';
import { mergePatch } from '../records/saveQueue.js';
import { resolveFieldAtPath } from './cellEdit/fieldPath.js';

const SYSTEM_PATHS = new Set(['createdAt', 'id', 'updatedAt']);

/** How a list or group's add row creates a record, decided on the server. */
export type InlineAddSetup = {
  /** The new record's data from the filters and the group, before the typed title. */
  data: Record<string, unknown>;
  /** A required field the row can't edit is empty: Enter opens the create form instead. */
  form: boolean;
  /** Required fields still empty that the row edits in place, by dot path. */
  pickers: string[];
  titlePath: string;
};

type PickerField = Field & { hasMany?: boolean; relationTo?: unknown };

const INPUT_TYPES = new Set(['date', 'email', 'number', 'radio', 'select', 'text', 'textarea']);

type Gate = { condition: Condition; siblings: string };

function gatesAt(fields: Field[], parts: string[], prefix = ''): Gate[] | undefined {
  const [name, ...rest] = parts;
  const own = (condition: Condition | undefined): Gate[] =>
    condition ? [{ condition, siblings: prefix }] : [];

  for (const field of fields) {
    if (field.type === 'tabs') {
      for (const tab of field.tabs) {
        const tabGates = [...own(field.admin?.condition), ...own(tab.admin?.condition)];
        const inner = tabHasName(tab)
          ? tab.name === name
            ? gatesAt(tab.fields, rest, `${prefix}${tab.name}.`)
            : undefined
          : gatesAt(tab.fields, parts, prefix);

        if (inner) return [...tabGates, ...inner];
      }
    } else if (!fieldAffectsData(field)) {
      const inner = fieldHasSubFields(field) ? gatesAt(field.fields, parts, prefix) : undefined;

      if (inner) return [...own(field.admin?.condition), ...inner];
    } else if (field.name === name) {
      if (rest.length === 0) return own(field.admin?.condition);

      const inner =
        field.type === 'group' ? gatesAt(field.fields, rest, `${prefix}${field.name}.`) : undefined;

      return inner ? [...own(field.admin?.condition), ...inner] : undefined;
    }
  }

  return undefined;
}

function staticDefaults(fields: Field[], prefix = ''): Record<string, unknown> {
  return fields.reduce<Record<string, unknown>>((data, field) => {
    if (field.type === 'tabs') {
      return field.tabs.reduce(
        (merged, tab) =>
          mergePatch(
            merged,
            staticDefaults(tab.fields, tabHasName(tab) ? `${prefix}${tab.name}.` : prefix),
          ),
        data,
      );
    }

    if (!fieldAffectsData(field)) {
      return fieldHasSubFields(field)
        ? mergePatch(data, staticDefaults(field.fields, prefix))
        : data;
    }

    if (field.type === 'group') {
      return mergePatch(data, staticDefaults(field.fields, `${prefix}${field.name}.`));
    }

    const value = 'defaultValue' in field ? field.defaultValue : undefined;

    return value === undefined || typeof value === 'function'
      ? data
      : mergePatch(data, setPath(`${prefix}${field.name}`, value));
  }, {});
}

function isShown(
  fields: Field[],
  path: string,
  data: Record<string, unknown>,
  user: PayloadRequest['user'] | undefined,
): boolean {
  return (gatesAt(fields, path.split('.')) ?? []).every(({ condition, siblings }) => {
    const siblingData = siblings ? getPath(data, siblings.slice(0, -1)) : data;

    try {
      return Boolean(
        condition(data, (siblingData ?? {}) as Record<string, unknown>, {
          blockData: {},
          operation: 'create',
          path: path.split('.'),
          user: user ?? null,
        }),
      );
    } catch {
      return true;
    }
  });
}

function emptiedPaths(data: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(data).flatMap(([key, value]) => {
    const path = `${prefix}${key}`;

    if (value === null || (Array.isArray(value) && value.length === 0)) return [path];

    return value && typeof value === 'object' && !Array.isArray(value)
      ? emptiedPaths(value as Record<string, unknown>, `${path}.`)
      : [];
  });
}

function hasOwnField({ admin }: PickerField): boolean {
  if (!admin?.components || !('Field' in admin.components)) return false;

  return admin.custom?.frogbot?.readOnlyField !== true;
}

function isRowPicker(field: PickerField): boolean {
  if (fieldIsVirtual(field) || field.hasMany === true) return false;
  if (hasOwnField(field)) return false;
  if (field.type === 'relationship') return typeof field.relationTo === 'string';

  return INPUT_TYPES.has(field.type);
}

/**
 * The add rows' setup for a list, as a function of a group's create data, or `undefined` when the
 * list adds no rows inline: `inlineAdd: false`, no create access, no text title, or an upload or
 * auth collection, whose create needs a file or a password. New records take the filters' values,
 * then the group's; field defaults are left to the create. A required field whose `admin.condition`
 * hides it on the new record needs no value, as on Payload's create, and one the "No value" group
 * empties needs one even when it has a default, because an explicit empty value skips the default.
 */
export function resolveInlineAdd({
  canCreate,
  collectionConfig,
  enabled,
  permissions,
  user,
  where,
}: {
  canCreate: boolean;
  collectionConfig: SanitizedCollectionConfig;
  enabled: boolean;
  permissions?: SanitizedCollectionPermission;
  /** The person adding, for `admin.condition`s that read it. */
  user?: PayloadRequest['user'];
  /** The view's filter and the person's filters, combined. */
  where?: Where;
}): ((group?: Record<string, unknown>) => InlineAddSetup) | undefined {
  const titlePath = collectionConfig.admin.useAsTitle;
  const title = (flattenTopLevelFields(collectionConfig.fields) as Field[]).find(
    (field) => fieldAffectsData(field) && field.name === titlePath,
  );

  const local = Boolean(collectionConfig.auth) && !collectionConfig.auth.disableLocalStrategy;

  if (
    !enabled ||
    !canCreate ||
    !titlePath ||
    (title?.type !== 'text' && title?.type !== 'textarea') ||
    fieldIsVirtual(title) ||
    !canCreateField(permissions?.fields, [titlePath]) ||
    collectionConfig.upload ||
    local
  ) {
    return undefined;
  }

  const field = (path: string): WhereDefaultField => {
    if (SYSTEM_PATHS.has(path)) return undefined;

    const found = resolveFieldAtPath<Field>(collectionConfig.fields, path)?.field;

    if (!found || !fieldAffectsData(found) || fieldIsVirtual(found)) return undefined;
    if (!canCreateField(permissions?.fields, path.split('.'))) return undefined;

    return { hasMany: 'hasMany' in found && found.hasMany === true };
  };

  const required = collectRequired(collectionConfig.fields, new Set([titlePath])).map(
    ({ path }) => path,
  );

  const defaults = staticDefaults(collectionConfig.fields);

  return (group) => {
    const data = newRecordData({ field, group, where });
    const created = mergePatch(defaults, data);
    const emptied = emptiedPaths(group ?? {}).filter((path) => {
      const found = resolveFieldAtPath<Field>(collectionConfig.fields, path)?.field;

      return (
        !required.includes(path) &&
        found !== undefined &&
        'required' in found &&
        found.required === true &&
        !fieldIsVirtual(found)
      );
    });

    const empty = [...required, ...emptied].filter((path) => {
      const value = getPath(data, path);

      return (
        (value === undefined ||
          value === null ||
          value === '' ||
          (Array.isArray(value) && value.length === 0)) &&
        isShown(collectionConfig.fields, path, created, user)
      );
    });

    const pickers = empty.filter((path) => {
      const found = resolveFieldAtPath<Field>(collectionConfig.fields, path)?.field;

      return (
        found !== undefined &&
        isRowPicker(found) &&
        canCreateField(permissions?.fields, path.split('.'))
      );
    });

    return { data, form: pickers.length < empty.length, pickers, titlePath };
  };
}
