import type { ClientField } from 'payload';
import { describe, expect, it } from 'vitest';

import { isEmptyValue, isKindReadOnly } from '../../../../../packages/ui/src/admin/fields/kind.js';

function field(readOnly?: boolean): ClientField {
  return {
    name: 'price',
    type: 'number',
    ...(readOnly === undefined ? {} : { admin: { readOnly } }),
  } as ClientField;
}

describe('isKindReadOnly', () => {
  it.each([
    ['the prop only', { field: field(), readOnly: true }, true],
    ['the field config only', { field: field(true) }, true],
    ['both', { field: field(true), readOnly: true }, true],
    ['neither', { field: field() }, false],
    ['neither, with both false', { field: field(false), readOnly: false }, false],
    ['the prop, with the field config false', { field: field(false), readOnly: true }, true],
  ])('is read-only from %s: %j', (_, props, expected) => {
    expect(isKindReadOnly(props)).toBe(expected);
  });
});

describe('isEmptyValue', () => {
  it.each([
    [null, true],
    [undefined, true],
    ['', true],
    [[], true],
    [0, false],
    [false, false],
    [['a'], false],
  ])('reads %j as empty: %s', (value, expected) => {
    expect(isEmptyValue(value)).toBe(expected);
  });
});
