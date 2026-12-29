import type { FieldAccess } from '../../../collections/config/types.js';
import type { FieldHook, NumberField, TextField } from '../../config/types.js';
import { rejectFieldOptions } from '../rejectFieldOptions.js';
import { SINGLE_VALUE_KEYS, type SingleValueArgs } from '../singleValue.js';

export type AssignedFieldArgs<TField extends NumberField | TextField> = Omit<
  SingleValueArgs<TField>,
  'access' | 'defaultValue' | 'localized' | 'required' | 'unique' | 'virtual'
> & {
  access?: { read?: FieldAccess };
};

const clearOnDuplicate: FieldHook = () => undefined;

/**
 * The options of a field only FrogBot writes: read-only, closed to create and update, and cleared
 * on duplicate.
 */
export function assignedField<
  TArgs extends AssignedFieldArgs<NumberField> | AssignedFieldArgs<TextField>,
>({ args, assign, factory }: { args: TArgs; assign: FieldHook; factory: string }): TArgs {
  rejectFieldOptions({
    factory,
    field: args,
    keys: [
      ...SINGLE_VALUE_KEYS,
      'localized',
      'defaultValue',
      'required',
      'unique',
      'virtual',
      'access.create',
      'access.update',
    ],
  });

  return {
    ...args,
    admin: { ...args.admin, readOnly: true },
    access: { ...args.access, create: () => false, update: () => false },
    hooks: {
      ...args.hooks,
      beforeChange: [assign, ...(args.hooks?.beforeChange ?? [])],
      beforeDuplicate: [clearOnDuplicate, ...(args.hooks?.beforeDuplicate ?? [])],
    },
  };
}
