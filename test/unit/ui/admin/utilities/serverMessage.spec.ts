import { describe, expect, it } from 'vitest';

import { serverMessage } from '../../../../../packages/ui/src/admin/utilities/serverMessage.js';

describe('serverMessage', () => {
  it.each([
    ['the first error', { errors: [{ message: 'Taken' }, { message: 'Other' }] }, 'Taken'],
    ['the error over the message', { errors: [{ message: 'Taken' }], message: 'Failed' }, 'Taken'],
    ['the message without errors', { errors: [], message: 'Failed' }, 'Failed'],
    [
      'nothing from an error that is not text',
      { errors: [{ message: { en: 'Taken' } }] },
      undefined,
    ],
    ['nothing from a message that is not text', { message: { code: 502 } }, undefined],
    ['nothing from an empty body', {}, undefined],
    ['nothing from a missing body', undefined, undefined],
  ])('reads %s', (_, body, expected) => {
    expect(serverMessage(body)).toBe(expected);
  });
});
