import { describe, expect, it, vi } from 'vitest';

import { buildSearchIndexes } from '../../../packages/db-mongodb/src/search/buildSearchIndexes.js';
import { parseSearchFilter } from '../../../packages/db-mongodb/src/search/queries/parseSearchFilter.js';

vi.mock('frogbot/search', () => import('../../../packages/frogbot/src/exports/search.js'));

describe('Mongo search filters on a hasMany field', () => {
  it('builds a filter on a hidden hasMany readers list, as Drive read access needs', () => {
    const adapter = {
      payload: {
        config: {},
        collections: {
          files: {
            config: {
              versions: false,
              flattenedFields: [
                { name: 'text', type: 'textarea' },
                { name: 'readers', type: 'text', hasMany: true },
              ],
            },
          },
        },
      },
    };

    const [lexical] = buildSearchIndexes({
      adapter: adapter as never,
      collection: 'files',
      index: {
        name: 'content',
        lexical: { fields: [{ path: 'text', localized: false }] },
        filterFields: {
          readers: { path: 'readers', type: 'string', localized: false, many: true, hidden: true },
        },
      } as never,
    });

    expect(() =>
      parseSearchFilter({
        fields: lexical.fields,
        index: 'content',
        query: { readers: { $in: ['user:1', 'everyone'] } },
      }),
    ).not.toThrow();
  });
});
