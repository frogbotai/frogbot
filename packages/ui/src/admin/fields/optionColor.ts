import type { OptionColor } from 'frogbot';
import type { ClientField, Field, FlattenedField } from 'payload';

const eventBorderColors: Record<OptionColor, string> = {
  blue: 'var(--special-multiplayer-blue)',
  gray: 'var(--color-border-strong)',
  green: 'var(--color-border-success-strong)',
  pink: 'var(--color-border-assistive-strong)',
  purple: 'var(--color-border-component-strong)',
  red: 'var(--color-border-danger-strong)',
  yellow: 'var(--color-border-warning-strong)',
};

export function getOptionColors(
  field: ClientField | Field | FlattenedField,
): Record<string, OptionColor> | undefined {
  const optionColors: unknown = field.admin?.custom?.frogbot?.optionColors;

  if (!optionColors || typeof optionColors !== 'object') return undefined;

  return optionColors as Record<string, OptionColor>;
}

export function hasOptionColors(field: ClientField | Field): boolean {
  return getOptionColors(field) !== undefined;
}

export function getOptionColor({
  field,
  value,
}: {
  field: ClientField | Field;
  value: unknown;
}): OptionColor | undefined {
  return pickOptionColor(getOptionColors(field), value);
}

/** Looks a value up in a field's option colors; an unlisted value is gray. */
export function pickOptionColor(
  optionColors: Record<string, OptionColor> | undefined,
  value: unknown,
): OptionColor | undefined {
  if (!optionColors) return undefined;

  const key = String(value);

  return Object.hasOwn(optionColors, key) ? optionColors[key] : 'gray';
}

/** The CSS color for an event whose color field holds `value`, from the field's option colors. */
export function resolveEventColor({
  optionColors,
  value,
}: {
  optionColors?: Record<string, OptionColor>;
  value: unknown;
}): string | undefined {
  const first: unknown = Array.isArray(value) ? value[0] : value;

  if (first === undefined || first === null || first === '') return undefined;

  const color = pickOptionColor(optionColors, first);

  return color ? eventBorderColors[color] : undefined;
}
