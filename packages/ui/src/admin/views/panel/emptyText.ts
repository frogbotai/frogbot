import { getTranslation, type I18nClient } from '@payloadcms/translations';
import { toWords } from 'payload/shared';

type Label =
  ((args: { i18n: I18nClient; t: I18nClient['t'] }) => string) | Record<string, string> | string;

type EmptyTextField = {
  admin?: unknown;
  label?: unknown;
  name?: string;
};

/**
 * What an empty property row reads: the field's `admin.placeholder`, else "No" and its label in
 * the current language, lower-cased, such as "No due date". A field with `label: false` or no
 * label is named by its field name in words, so `accountOwner` reads "No account owner".
 */
export function emptyText(field: EmptyTextField, i18n: I18nClient): string {
  const placeholder = (field.admin as { placeholder?: unknown } | undefined)?.placeholder;

  if (placeholder) return String(getTranslation(placeholder as Label, i18n));

  const label = field.label ? getTranslation(field.label as Label, i18n) : '';
  const words = typeof label === 'string' && label ? label : toWords(field.name ?? '');

  return `No ${words.toLowerCase()}`;
}
