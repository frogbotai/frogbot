import { describe, expect, it } from 'vitest';

import { optionLabel } from '../../../../../packages/ui/src/admin/fields/optionLabel';

const i18n = { fallbackLanguage: 'en', language: 'de', t: (key: string) => key } as never;

const options = [
  'plain',
  { label: 'In progress', value: 'doing' },
  { label: { de: 'Fertig', en: 'Done' }, value: 'done' },
  { label: '', value: 'blank' },
];

describe('optionLabel', () => {
  it.each([
    ["an option's label", 'doing', 'In progress'],
    ["the label in the reader's language", 'done', 'Fertig'],
    ['an option written as a string', 'plain', 'plain'],
    ['the value of an option with a blank label', 'blank', 'blank'],
    ['a value no option has', 'archived', 'archived'],
    ['a value that is not text', 3, '3'],
  ])('shows %s', (_case, value, label) => {
    expect(optionLabel({ i18n, options, value })).toBe(label);
  });
});
