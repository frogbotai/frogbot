import type {
  Field,
  SanitizedCollectionConfig,
  SanitizedCollectionPermission,
  SanitizedFieldsPermissions,
} from 'payload';
import { fieldAffectsData, fieldIsVirtual, flattenTopLevelFields } from 'payload/shared';

import { resolveGroupField } from '../groups/resolve.js';
import { collectRequired, type RequiredField } from '../inlineAdd/requiredFields.js';

/** How a board's "+ Add" creates a card: inline by title, or through the prefilled create form. */
export type BoardInlineAdd = {
  /** Uncategorized opens the form even when `inline` is on, because the group field is required. */
  groupRequired: boolean;
  inline: boolean;
  /**
   * Required fields with no `defaultValue` and no `beforeValidate` hook, besides the title and the
   * group field. The board fills them from the filter, else asks with a picker, else opens the form.
   */
  required: RequiredField[];
};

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
 * Decides on the server, where defaults and hooks are visible, whether "+ Add" can type a card in
 * place, and which required fields it still needs. Collection hooks and custom `validate`
 * functions can't be read, so a save can still fail; the card then offers the form.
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
  if (!useAsTitle || useAsTitle === 'id') return { groupRequired, inline: false, required: [] };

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
    !local;

  return {
    groupRequired,
    inline,
    required: collectRequired(collectionConfig.fields, new Set([useAsTitle, groupBy])),
  };
}
