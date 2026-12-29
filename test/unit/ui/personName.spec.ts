import { describe, expect, it } from 'vitest';

import { personName } from '../../../packages/ui/src/lib/person-name.js';

const email = 'ana@example.com';

describe('personName', () => {
  it.each([
    ['the title field', { id: 1, email, name: ' Ana Ruiz ' }, 'name', 'Ana Ruiz'],
    ['a name with an @ in it', { id: 1, email, name: 'Ana @ Acme' }, 'name', 'Ana @ Acme'],
    ['the name beside an address', { id: 1, name: `Ana Ruiz <${email}>` }, 'name', 'Ana Ruiz'],
    ['the email when the name is blank', { id: 1, email, name: ' ' }, 'name', 'ana'],
    ['the email when users have no title field', { id: 1, email }, undefined, 'ana'],
    ['the email when it is the title field', { id: 1, email }, 'email', 'ana'],
    ['the first of two addresses', { id: 1, name: `${email}, bob@example.com` }, 'name', 'ana'],
    ['the id when there is nothing else', { id: 1 }, 'name', '#1'],
    ['the id when the email has no name', { id: 1, email: '@example.com' }, 'name', '#1'],
    ['nobody in particular when the person is gone', null, 'name', 'Someone'],
  ])('shows %s', (_shown, person, titleField, name) => {
    expect(personName(person, titleField)).toBe(name);
  });

  it('reads the longest name a text field allows without stalling the server', () => {
    const name = 'a'.repeat(40_000);
    const start = performance.now();

    expect(personName({ id: 1, name }, 'name')).toBe(name);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
