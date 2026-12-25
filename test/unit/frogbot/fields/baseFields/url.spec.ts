import { describe, expect, it } from 'vitest';

import { urlField } from '../../../../../packages/frogbot/src/fields/baseFields/url/index.js';
import { validateField } from './validateField.js';

const message = 'Enter a web address such as https://example.com.';

describe('urlField', () => {
  it('returns a text field marked as a URL', () => {
    const field = urlField({ name: 'website' });

    expect(field.type).toBe('text');
    expect(field.admin?.custom).toEqual({ frogbot: { kind: { type: 'url' } } });
  });

  it('uses FieldCell for the list cell and the text input for editing', () => {
    const field = urlField({ name: 'website' });

    expect(field.admin?.components).toEqual({ Cell: '@frogbotai/ui/admin#FieldCell' });
  });
});

describe('urlField option errors', () => {
  it.each([
    [{ hasMany: true }, 'urlField "website": hasMany is not supported'],
    [{ minRows: 1 }, 'urlField "website": minRows is not supported'],
    [{ maxRows: 2 }, 'urlField "website": maxRows is not supported'],
  ])('rejects %o at call time', (options, message) => {
    expect(() => urlField({ name: 'website', ...(options as object) })).toThrow(new Error(message));
  });
});

describe('urlField validate', () => {
  it.each([
    ['https://example.com', true],
    ['http://example.com', true],
    ['example.com/pricing', true],
    ['javascript:alert(1)', message],
    ['mailto:a@b.com', message],
    ['a b.com', message],
    ['localhost:3000', message],
    [null, true],
    ['', true],
  ])('validates %j', async (value, expected) => {
    expect(await validateField(urlField({ name: 'website' }), value)).toBe(expected);
  });
});
