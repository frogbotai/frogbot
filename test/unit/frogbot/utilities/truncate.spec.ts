import { describe, expect, it } from 'vitest';

import { truncate } from '../../../../packages/frogbot/src/utilities/truncate.js';

describe('truncate', () => {
  it.each([
    ['keeps text that fits', 'abcdef', 6, 'abcdef'],
    ['counts the ellipsis', 'abcdefg', 6, 'abcde…'],
    ['drops an emoji the cut would split', 'abcd🐸fg', 6, 'abcd…'],
    ['keeps an emoji that fits whole', 'abc🐸fgh', 6, 'abc🐸…'],
    ['trims a space before the ellipsis', 'abcd efgh', 6, 'abcd…'],
    ['cuts nothing without a limit', 'abcdef', Infinity, 'abcdef'],
  ])('%s', (_name, text, maxLength, expected) => {
    expect(truncate(text, maxLength)).toBe(expected);
  });
});
