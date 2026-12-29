import { getObjectDotNotation } from 'payload/shared';

export type RejectFieldOptionsArgs = {
  factory: string;
  field: { name: string };
  keys: readonly string[];
};

export function describeOptionValue(value: unknown): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

export function rejectFieldOptions({ factory, field, keys }: RejectFieldOptionsArgs): void {
  const key = keys.find((name) => getObjectDotNotation(field, name) !== undefined);

  if (key) throw new Error(`${factory} "${field.name}": ${key} is not supported`);
}
