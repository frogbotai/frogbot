import type { TextField } from '../../config/types.js';
import { applyFieldKind } from '../applyFieldKind.js';
import { rejectFieldOptions } from '../rejectFieldOptions.js';
import { SINGLE_VALUE_KEYS, type SingleValueArgs } from '../singleValue.js';
import { getPhoneHref } from './formatPhone.js';

export type PhoneFieldArgs = SingleValueArgs<TextField>;

export function phoneField(args: PhoneFieldArgs): TextField {
  rejectFieldOptions({ factory: 'phoneField', field: args, keys: SINGLE_VALUE_KEYS });

  return applyFieldKind(
    { ...args, type: 'text' },
    {
      kind: { type: 'phone' },
      cell: true,
      Field: '@frogbotai/ui/admin#PhoneField',
      check: (value) =>
        getPhoneHref({ value }) ? true : 'Enter a phone number with 7 to 15 digits.',
      description: 'Phone number as text, for example +44 20 7946 0958 or (415) 555-9876',
    },
  );
}
