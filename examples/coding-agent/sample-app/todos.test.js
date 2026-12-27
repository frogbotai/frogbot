import assert from 'node:assert/strict';
import { test } from 'node:test';

import { add, list, toggle } from './todos.js';

test('adds a todo', () => {
  add('Buy milk');

  assert.equal(list().at(-1).text, 'Buy milk');
});

test('toggles a todo', () => {
  const { id } = add('Walk the dog');

  assert.equal(toggle(id).done, true);
});
