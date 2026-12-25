import { expect, it } from 'vitest';

import { databasePath } from '../../../packages/db-sqlite/src/databasePath.js';

it.each([
  ['file:./my%20app.db', './my app.db'],
  ['file:app.db?mode=ro', 'app.db'],
  ['file:/data/app.db', '/data/app.db'],
  ['file:///data/app.db', '/data/app.db'],
  ['file://localhost/data/app.db', '/data/app.db'],
  ['file://LOCALHOST/data/app.db', '/data/app.db'],
])('reads %s as %s', (url, path) => {
  expect(databasePath(url)).toBe(path);
});

it('leaves a URL that names a host for libSQL to refuse', () => {
  expect(databasePath('file://data.db')).toBe('//data.db');
});
