import { getTranslation, type I18nClient } from '@payloadcms/translations';
import type { Option } from 'payload';

export function isEmptyReadOnlyValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

export function toValueList(value: unknown): unknown[] {
  return (Array.isArray(value) ? value : [value]).filter((item) => !isEmptyReadOnlyValue(item));
}

/** An option's label for a stored value, or the value itself when no option has it. */
export function optionLabel({
  i18n,
  options,
  value,
}: {
  i18n: I18nClient;
  options: readonly Option[];
  value: unknown;
}): string {
  const option = options.find(
    (candidate) => (typeof candidate === 'string' ? candidate : candidate.value) === value,
  );

  if (option === undefined) return String(value);
  if (typeof option === 'string') return option;

  const label = getTranslation(option.label, i18n);

  return typeof label === 'string' && label ? label : option.value;
}
