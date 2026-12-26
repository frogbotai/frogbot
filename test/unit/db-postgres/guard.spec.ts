import { describe, expect, it } from 'vitest';

import { findLosses } from '../../../packages/db-postgres/src/schema/guard.js';
import type { LiveSchema } from '../../../packages/db-postgres/src/schema/live.js';

const live: LiveSchema = new Map([
  [
    'posts',
    {
      name: 'posts',
      columns: [],
      searchColumns: new Set(['frogbot_search_a']),
      foreignKeys: [],
      indexes: [],
      names: new Set(),
      rows: 1,
    },
  ],
]);

describe('findLosses', () => {
  it("allows dropping a generated search column, but not an app's column with the same prefix", () => {
    const statements = [
      'ALTER TABLE "posts" DROP COLUMN "frogbot_search_a";',
      'ALTER TABLE "posts" DROP COLUMN "frogbot_search_notes";',
    ];

    expect(findLosses(statements, live)).toEqual([
      { kind: 'column', table: 'posts', column: 'frogbot_search_notes' },
    ]);
  });
});
