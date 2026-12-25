import type { Field } from 'payload';
import { fieldAffectsData, fieldHasSubFields, fieldIsVirtual, tabHasName } from 'payload/shared';

import { isDateMenuField } from '../List/cellEdit/dateInput.js';

/** A required field with no default, which a new record needs a value for. */
export type RequiredField = {
  path: string;
  /** Whether `InlineAddPicker` can set it, or only the create form can. */
  pickable: boolean;
};

const INPUT_TYPES = new Set(['email', 'number', 'radio', 'select', 'text', 'textarea']);

function hasOwnField({ admin }: Field): boolean {
  if (!admin?.components || !('Field' in admin.components)) return false;

  return admin.custom?.frogbot?.readOnlyField !== true;
}

/**
 * Whether `InlineAddPicker` can set a field: one value of a select, radio, relationship, text or
 * number field, or a date the date menu takes, drawn by Payload's own `Field`.
 */
export function isPickable(field: Field): boolean {
  if (fieldIsVirtual(field) || hasOwnField(field)) return false;
  if ('hasMany' in field && field.hasMany === true) return false;
  if (field.type === 'relationship') return typeof field.relationTo === 'string';

  return isDateMenuField(field) || INPUT_TYPES.has(field.type);
}

/**
 * The required fields a create from a title alone would leave empty: required, with no
 * `defaultValue` and no field `beforeValidate` hook to fill them, and not in `skip`, by dot path.
 */
export function collectRequired(
  fields: Field[],
  skip: Set<string>,
  prefix = '',
  found: RequiredField[] = [],
): RequiredField[] {
  for (const field of fields) {
    if (field.type === 'tabs') {
      for (const tab of field.tabs) {
        collectRequired(
          tab.fields,
          skip,
          tabHasName(tab) ? `${prefix}${tab.name}.` : prefix,
          found,
        );
      }
    } else if (!fieldAffectsData(field)) {
      if (fieldHasSubFields(field)) collectRequired(field.fields, skip, prefix, found);
    } else if (field.type === 'group') {
      collectRequired(field.fields, skip, `${prefix}${field.name}.`, found);
    } else {
      const path = `${prefix}${field.name}`;

      if (
        !skip.has(path) &&
        !fieldIsVirtual(field) &&
        'required' in field &&
        field.required === true &&
        field.defaultValue === undefined &&
        !field.hooks?.beforeValidate?.length
      ) {
        found.push({ path, pickable: isPickable(field) });
      }
    }
  }

  return found;
}
