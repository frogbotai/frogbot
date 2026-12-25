import type { NumberField } from '../../config/types.js';
import { applyFieldKind } from '../applyFieldKind.js';
import { describeOptionValue, rejectFieldOptions } from '../rejectFieldOptions.js';
import { SINGLE_VALUE_KEYS, type SingleValueArgs } from '../singleValue.js';

export type RatingFieldArgs = Omit<SingleValueArgs<NumberField>, 'max' | 'min'> & {
  max?: number;
};

export function ratingField(args: RatingFieldArgs): NumberField {
  const { max = 5, ...rest } = args;

  rejectFieldOptions({ factory: 'ratingField', field: args, keys: [...SINGLE_VALUE_KEYS, 'min'] });

  if (!Number.isInteger(max) || max < 1 || max > 10) {
    throw new Error(
      `ratingField "${args.name}": max must be a whole number from 1 to 10, got ${describeOptionValue(max)}`,
    );
  }

  return applyFieldKind(
    { ...rest, type: 'number', min: 1, max },
    {
      kind: { type: 'rating', max },
      cell: true,
      Field: '@frogbotai/ui/admin#RatingField',
      check: (value) =>
        Number.isInteger(value) ? true : `Enter a whole number of stars from 1 to ${max}.`,
      description: `Whole-number rating from 1 to ${max}`,
      integer: true,
    },
  );
}
