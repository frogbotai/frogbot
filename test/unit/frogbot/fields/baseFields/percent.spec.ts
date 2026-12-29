import { describe, expect, it } from 'vitest';

import { percentField } from '../../../../../packages/frogbot/src/fields/baseFields/percent/index.js';
import { validateField } from './validateField.js';

describe('percentField', () => {
  it('returns a number field marked as a percent with no decimals', () => {
    const field = percentField({ name: 'progress' });

    expect(field.type).toBe('number');
    expect(field.admin?.custom).toEqual({
      frogbot: { kind: { type: 'percent', precision: 0 } },
    });
  });

  it('records the precision in the marker and not on the field', () => {
    const field = percentField({ name: 'progress', precision: 2 });

    expect(field.admin?.custom?.frogbot).toEqual({ kind: { type: 'percent', precision: 2 } });
    expect(field).not.toHaveProperty('precision');
  });

  it('uses FieldCell for the list cell and PercentField for editing', () => {
    const field = percentField({ name: 'progress' });

    expect(field.admin?.components).toEqual({
      Cell: '@frogbotai/ui/admin#FieldCell',
      Field: '@frogbotai/ui/admin#PercentField',
    });
  });
});

describe('percentField option errors', () => {
  it.each([
    [
      { precision: 9 },
      'percentField "progress": precision must be a whole number from 0 to 8, got 9',
    ],
    [
      { precision: -1 },
      'percentField "progress": precision must be a whole number from 0 to 8, got -1',
    ],
    [
      { precision: 1.5 },
      'percentField "progress": precision must be a whole number from 0 to 8, got 1.5',
    ],
    [
      { precision: '2' },
      'percentField "progress": precision must be a whole number from 0 to 8, got "2"',
    ],
  ])('rejects %o at call time', (options, message) => {
    expect(() => percentField({ name: 'progress', ...(options as object) })).toThrow(
      new Error(message),
    );
  });
});

describe('percentField validate', () => {
  it('accepts negative and fractional values', async () => {
    const field = percentField({ name: 'progress' });

    expect(await validateField(field, -0.125)).toBe(true);
  });
});
