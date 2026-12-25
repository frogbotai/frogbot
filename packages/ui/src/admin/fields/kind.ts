export type FieldKind = { type: string } & Record<string, unknown>;

export function getFieldKind(field: {
  admin?: { [key: string]: unknown; custom?: { frogbot?: { kind?: unknown } } };
}): FieldKind | undefined {
  const kind = field.admin?.custom?.frogbot?.kind;

  if (!kind || typeof kind !== 'object') return undefined;

  if (typeof (kind as { type?: unknown }).type !== 'string') return undefined;

  return kind as FieldKind;
}

export function isKindReadOnly({
  field,
  readOnly,
}: {
  field: { admin?: { readOnly?: boolean } };
  readOnly?: boolean;
}): boolean {
  return Boolean(readOnly || field.admin?.readOnly);
}

/** Whether a stored value has nothing to show: null, undefined, an empty string or an empty list. */
export function isEmptyValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}
