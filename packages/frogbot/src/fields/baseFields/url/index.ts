import type { TextField } from '../../config/types.js';
import { applyFieldKind } from '../applyFieldKind.js';
import { rejectFieldOptions } from '../rejectFieldOptions.js';
import { SINGLE_VALUE_KEYS, type SingleValueArgs } from '../singleValue.js';
import { getUrlHref } from './getUrlHref.js';

export type UrlFieldArgs = SingleValueArgs<TextField>;

export function urlField(args: UrlFieldArgs): TextField {
  rejectFieldOptions({ factory: 'urlField', field: args, keys: SINGLE_VALUE_KEYS });

  return applyFieldKind(
    { ...args, type: 'text' },
    {
      kind: { type: 'url' },
      cell: true,
      check: (value) =>
        getUrlHref({ value }) ? true : 'Enter a web address such as https://example.com.',
      description: 'Web address, for example https://example.com or example.com',
    },
  );
}
