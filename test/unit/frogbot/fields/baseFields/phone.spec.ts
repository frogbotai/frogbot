import { describe, expect, it } from 'vitest';

import { phoneField } from '../../../../../packages/frogbot/src/fields/baseFields/phone/index.js';
import { validateField } from './validateField.js';

const message = 'Enter a phone number with 7 to 15 digits.';

describe('phoneField', () => {
  it('returns a text field marked as a phone number', () => {
    const field = phoneField({ name: 'phone' });

    expect(field.type).toBe('text');
    expect(field.admin?.custom).toEqual({ frogbot: { kind: { type: 'phone' } } });
  });

  it('uses FieldCell for the list cell and PhoneField for editing', () => {
    const field = phoneField({ name: 'phone' });

    expect(field.admin?.components).toEqual({
      Cell: '@frogbotai/ui/admin#FieldCell',
      Field: '@frogbotai/ui/admin#PhoneField',
    });
  });
});

describe('phoneField option errors', () => {
  it.each([
    [{ hasMany: true }, 'phoneField "phone": hasMany is not supported'],
    [{ minRows: 1 }, 'phoneField "phone": minRows is not supported'],
    [{ maxRows: 2 }, 'phoneField "phone": maxRows is not supported'],
  ])('rejects %o at call time', (options, message) => {
    expect(() => phoneField({ name: 'phone', ...(options as object) })).toThrow(new Error(message));
  });
});

describe('phoneField validate', () => {
  it.each([
    ['5551234567', true],
    ['+44 20 7946 0958', true],
    ['call me', message],
    ['123', message],
    [null, true],
    ['', true],
  ])('validates %j', async (value, expected) => {
    expect(await validateField(phoneField({ name: 'phone' }), value)).toBe(expected);
  });
});
