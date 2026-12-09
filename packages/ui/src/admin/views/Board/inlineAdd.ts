import type {
  Field,
  SanitizedCollectionConfig,
  SanitizedCollectionPermission,
  SanitizedFieldsPermissions,
} from 'payload';
import {
  fieldAffectsData,
  fieldHasSubFields,
  fieldIsVirtual,
  flattenTopLevelFields,
  tabHasName,
} from 'payload/shared';

import { resolveGroupField } from '../groups/resolve.js';

/** How a board's "+ Add" creates a card: inline by title, or through the prefilled create form. */
export type BoardInlineAdd = {
  /** Uncategorized opens the form even when `inline` is on, because the group field is required. */
  groupRequired: boolean;
  inline: boolean;
};

/**
 * The required fields a create from a title alone would leave empty: required, with no
 * `defaultValue` and no field `beforeValidate` hook to fill them, and not in `skip`, by dot path.
 */
export function blockingFieldPaths(fields: Field[], skip: Set<string>, prefix = ''): string[] {
  return fields.flatMap((field): string[] => {
    if (field.type === 'tabs') {
      return field.tabs.flatMap((tab) =>
        tabHasName(tab)
          ? blockingFieldPaths(tab.fields, skip, `${prefix}${tab.name}.`)
          : blockingFieldPaths(tab.fields, skip, prefix),
      );
    }

    if (!fieldAffectsData(field)) {
      return fieldHasSubFields(field) ? blockingFieldPaths(field.fields, skip, prefix) : [];
    }

    const path = `${prefix}${field.name}`;

    if (field.type === 'group') return blockingFieldPaths(field.fields, skip, `${path}.`);

    return !skip.has(path) &&
      !fieldIsVirtual(field) &&
      'required' in field &&
      field.required === true &&
      field.defaultValue === undefined &&
      !field.hooks?.beforeValidate?.length
      ? [path]
      : [];
  });
}

/** Whether field permissions let the user set the field at a path on create. */
export function canCreateField(
  fields: SanitizedFieldsPermissions | undefined,
  path: string[],
): boolean {
  if (fields === undefined || fields === true) return true;

  const [name, ...rest] = path;
  const permission = fields[name];

  if (permission === true) return true;
  if (!permission?.create) return false;

  return rest.length === 0 || canCreateField(permission.fields, rest);
}

/**
 * Decides on the server, where defaults and hooks are visible, whether "+ Add" can save a card
 * from its title alone. Collection hooks and custom `validate` functions can't be read, so a save
 * can still fail; the card then offers the form.
 */
export function getInlineAdd({
  collectionConfig,
  groupBy,
  permissions,
}: {
  collectionConfig: SanitizedCollectionConfig;
  groupBy: string;
  permissions?: SanitizedCollectionPermission;
}): BoardInlineAdd {
  const groupField = resolveGroupField(collectionConfig.fields, groupBy);
  const groupRequired = Boolean(
    groupField && 'required' in groupField && groupField.required === true,
  );

  const useAsTitle = collectionConfig.admin.useAsTitle;
  if (!useAsTitle || useAsTitle === 'id') return { groupRequired, inline: false };

  const title = (flattenTopLevelFields(collectionConfig.fields) as Field[]).find(
    (field) => fieldAffectsData(field) && field.name === useAsTitle,
  );

  const local = Boolean(collectionConfig.auth) && !collectionConfig.auth.disableLocalStrategy;

  const inline =
    (title?.type === 'text' || title?.type === 'textarea') &&
    !fieldIsVirtual(title) &&
    canCreateField(permissions?.fields, [useAsTitle]) &&
    canCreateField(permissions?.fields, groupBy.split('.')) &&
    !collectionConfig.upload &&
    !local &&
    blockingFieldPaths(collectionConfig.fields, new Set([useAsTitle, groupBy])).length === 0;

  return { groupRequired, inline };
}
