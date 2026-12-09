import type { FlattenedField } from 'payload';
import { describe, expect, it } from 'vitest';

import { pickRowFacts } from '../../../../../packages/ui/src/admin/widgets/CollectionQuery/rows.js';

const fields = [
  { name: 'name', type: 'text' },
  { name: 'company', type: 'relationship' },
  { name: 'stage', type: 'select', options: [] },
  { name: 'tags', type: 'select', hasMany: true, options: [] },
  { name: 'amount', type: 'number' },
  { name: 'closeDate', type: 'date' },
] as unknown as FlattenedField[];

describe('pickRowFacts', () => {
  it("takes the first select and number from the list view's columns", () => {
    const facts = pickRowFacts({
      fields,
      sortField: 'closeDate',
      titleField: 'name',
      views: [
        { type: 'board', defaultFields: ['name', 'amount'] },
        {
          type: 'list',
          defaultFields: ['name', 'company', 'tags', 'stage', 'amount', 'closeDate'],
        },
      ],
    });

    expect(facts.map(({ field, kind }) => [field.name, kind])).toEqual([
      ['stage', 'select'],
      ['amount', 'number'],
    ]);
  });

  it('puts a select or number sort field first, so the row shows what it is sorted by', () => {
    const views = [{ type: 'list' as const, defaultFields: ['name', 'company', 'stage'] }];

    expect(
      pickRowFacts({ fields, sortField: 'amount', titleField: 'name', views }).map(
        ({ field }) => field.name,
      ),
    ).toEqual(['stage', 'amount']);
    expect(
      pickRowFacts({ fields, sortField: 'stage', titleField: 'name', views }).map(
        ({ field }) => field.name,
      ),
    ).toEqual(['stage']);
  });

  it('skips the title and a date sort field and shows nothing without columns', () => {
    expect(
      pickRowFacts({
        fields,
        sortField: 'closeDate',
        titleField: 'name',
        views: [{ type: 'list', defaultFields: ['name', 'closeDate'] }],
      }),
    ).toEqual([]);
    expect(pickRowFacts({ fields, titleField: 'name', views: [] })).toEqual([]);
  });
});
