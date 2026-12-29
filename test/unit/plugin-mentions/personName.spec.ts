import { describe, expect, it } from 'vitest';

import { personName } from '../../../packages/plugins/plugin-mentions/src/people.js';

describe('personName', () => {
  it('uses the title field', () => {
    expect(personName({ id: 1, email: 'ana@example.com', name: 'Ana Ruiz' }, 'name')).toBe(
      'Ana Ruiz',
    );
  });

  it.each([
    ['the person has no name', { id: 1, email: 'ana@example.com' }, 'name'],
    ['users have no title field', { id: 1, email: 'ana@example.com' }, undefined],
    ['the title field is the email', { id: 1, email: 'ana@example.com' }, 'email'],
  ])('never shows the whole email address when %s', (_when, person, titleField) => {
    expect(personName(person, titleField)).toBe('ana');
  });

  it('says Someone when the person has neither a name nor an email', () => {
    expect(personName({ id: 1 }, 'name')).toBe('Someone');
  });
});
