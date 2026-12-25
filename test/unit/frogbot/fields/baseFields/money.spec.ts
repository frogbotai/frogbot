import { createClientField } from 'payload';
import { describe, expect, it } from 'vitest';

import { moneyField } from '../../../../../packages/frogbot/src/fields/baseFields/money/index.js';
import type { TextField } from '../../../../../packages/frogbot/src/fields/config/types.js';

type Schema = Parameters<NonNullable<TextField['jsonSchema']>[number]>[0]['jsonSchema'];

function runSchema(field: { jsonSchema?: TextField['jsonSchema'] }, jsonSchema: Schema) {
  return (field.jsonSchema ?? []).reduce(
    (schema, entry) => entry({ jsonSchema: schema, variant: 'output' }),
    jsonSchema,
  );
}

describe('moneyField', () => {
  it('records the currency and precision in the marker', () => {
    const field = moneyField({ name: 'price', currency: 'EUR', precision: 4 });

    expect(field.admin?.custom?.frogbot).toEqual({
      kind: { type: 'money', currency: 'EUR', precision: 4 },
    });
  });

  it('uses FieldCell for the list cell and MoneyField for editing', () => {
    const field = moneyField({ name: 'price' });

    expect(field.admin?.components).toEqual({
      Cell: '@frogbotai/ui/admin#FieldCell',
      Field: '@frogbotai/ui/admin#MoneyField',
    });
  });

  it('does not keep currency or precision on the field', () => {
    const field = moneyField({ name: 'price', currency: 'EUR', precision: 2 });

    expect(field).not.toHaveProperty('currency');
    expect(field).not.toHaveProperty('precision');
  });
});

describe('moneyField option errors', () => {
  it.each([
    [
      { currency: 'usd' },
      'moneyField "price": currency "usd" must be a three-letter uppercase ISO 4217 code',
    ],
    [
      { currency: 'US' },
      'moneyField "price": currency "US" must be a three-letter uppercase ISO 4217 code',
    ],
    [
      { precision: -1 },
      'moneyField "price": precision must be \'auto\' or a whole number from 0 to 100, got -1',
    ],
    [
      { precision: 2.5 },
      'moneyField "price": precision must be \'auto\' or a whole number from 0 to 100, got 2.5',
    ],
    [
      { precision: 101 },
      'moneyField "price": precision must be \'auto\' or a whole number from 0 to 100, got 101',
    ],
    [{ hasMany: true }, 'moneyField "price": hasMany is not supported'],
    [{ minRows: 1 }, 'moneyField "price": minRows is not supported'],
    [{ maxRows: 2 }, 'moneyField "price": maxRows is not supported'],
  ])('rejects %o at call time', (options, message) => {
    expect(() => moneyField({ name: 'price', ...(options as object) })).toThrow(new Error(message));
  });
});

describe('moneyField jsonSchema', () => {
  it('names the field currency', () => {
    const field = moneyField({ name: 'price', currency: 'EUR' });

    expect(runSchema(field, { type: 'number' }).description).toBe(
      'Decimal amount in EUR, in whole units, not minor units such as cents',
    );
  });
});

describe('moneyField in the admin', () => {
  it('sends the marker but not the agent text to the browser', () => {
    const field = moneyField({ name: 'price', admin: { description: 'Retail price' } });

    const clientField = createClientField({
      defaultIDType: 'number',
      field: field as never,
      i18n: { t: (key: string) => key } as never,
      importMap: {},
    });

    expect(clientField).not.toHaveProperty('jsonSchema');
    expect(clientField.admin).not.toHaveProperty('components');
    expect(clientField.admin?.custom).toEqual({
      frogbot: { kind: { type: 'money', currency: 'USD', precision: 'auto' } },
    });
    expect(clientField.admin).toMatchObject({ description: 'Retail price' });
  });
});
