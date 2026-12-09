import type {
  Field,
  SanitizedCollectionConfig,
  SanitizedCollectionPermission,
  Where,
} from 'payload';
import { fieldAffectsData, fieldIsVirtual, flattenTopLevelFields } from 'payload/shared';

import { canCreateField, collectRequired } from '../Board/inlineAdd.js';
import { getPath } from '../cells.js';
import { newRecordData, type WhereDefaultField } from '../groups/whereDefaults.js';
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

function isRowPicker(field: PickerField): boolean {
  if (fieldIsVirtual(field) || field.hasMany === true) return false;
  if (field.admin?.components && 'Field' in field.admin.components) return false;
  if (field.type === 'relationship') return typeof field.relationTo === 'string';

  return INPUT_TYPES.has(field.type);
}

/**
 * The add rows' setup for a list, as a function of a group's create data, or `undefined` when the
 * list adds no rows inline: `inlineAdd: false`, no create access, no text title, or an upload or
 * auth collection, whose create needs a file or a password. New records take the filters' values,
 * then the group's; field defaults are left to the create.
 */
export function resolveInlineAdd({
  canCreate,
  collectionConfig,
  enabled,
  permissions,
  where,
}: {
  canCreate: boolean;
  collectionConfig: SanitizedCollectionConfig;
  enabled: boolean;
  permissions?: SanitizedCollectionPermission;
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

  return (group) => {
    const data = newRecordData({ field, group, where });
    const empty = required.filter((path) => {
      const value = getPath(data, path);

      return value === undefined || value === null || value === '';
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
