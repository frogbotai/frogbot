import type { NumberField, TextField } from '../config/types.js';

export const SINGLE_VALUE_KEYS = ['hasMany', 'minRows', 'maxRows'] as const;

/** The options of a text or number field that holds one value. */
export type SingleValueArgs<TField extends NumberField | TextField> = Omit<
  Extract<TField, { hasMany?: false | undefined }>,
  'type' | (typeof SINGLE_VALUE_KEYS)[number]
>;
