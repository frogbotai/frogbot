import { getTranslation } from '@payloadcms/translations';
import type { ClientField } from 'payload';

/** A field's label, or its `path` when the field has none or hides it with `label: false`. */
export function fieldLabel(
  field: ClientField | undefined,
  path: string,
  i18n: Parameters<typeof getTranslation>[1],
): string {
  const label = field && 'label' in field ? field.label : undefined;
  const text = label ? getTranslation(label as string, i18n) : undefined;

  return typeof text === 'string' && text ? text : path;
}
