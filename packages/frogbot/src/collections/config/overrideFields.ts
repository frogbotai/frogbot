import type { Field } from '../../fields/config/types.js';
import { flattenTopLevelFields } from '../../seams/config.js';
import type { CollectionOverrides } from './types.js';

export type OverrideFieldsProps = {
  /** The plugin and its option, for the error: `[plugin-forms] formOverrides`. */
  option: string;
  defaultFields: Field[];
  fields: CollectionOverrides['fields'];
};

const fieldNames = (fields: Field[]): string[] =>
  flattenTopLevelFields(fields).flatMap((field) =>
    'name' in field && field.name ? [field.name] : [],
  );

/** A plugin collection's fields after the app's `overrides.fields`, which must keep the plugin's own. */
export function overrideFields({ option, defaultFields, fields }: OverrideFieldsProps): Field[] {
  if (!fields) return defaultFields;

  const required = fieldNames(defaultFields);
  const overridden = fields({ defaultFields });
  const names = fieldNames(overridden);
  const missing = required.find((name) => !names.includes(name));
  const repeated = names.find((name, index) => names.indexOf(name) !== index);

  if (missing) throw new Error(`${option}.fields must keep '${missing}'.`);
  if (repeated) throw new Error(`${option}.fields names '${repeated}' twice.`);

  return overridden;
}
