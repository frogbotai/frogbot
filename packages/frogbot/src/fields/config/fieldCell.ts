import type { Field } from './types.js';

export const FIELD_CELL_PATH = '@frogbotai/ui/admin#FieldCell';

export function withFieldCell<T extends Field>(field: T): T {
  const admin = ('admin' in field ? field.admin : undefined) as
    { components?: { Cell?: unknown } } | undefined;

  if (admin?.components?.Cell) return field;

  return {
    ...field,
    admin: { ...admin, components: { ...admin?.components, Cell: FIELD_CELL_PATH } },
  };
}
