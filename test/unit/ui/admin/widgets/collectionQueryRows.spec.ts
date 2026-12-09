import type { FlattenedField } from 'payload';
import { describe, expect, it } from 'vitest';

import {
  formatRowDate,
  pickRowFacts,
  rowSelect,
} from '../../../../../packages/ui/src/admin/widgets/CollectionQuery/rows.js';

const fields = [
  { name: 'name', type: 'text' },
  { name: 'company', type: 'relationship', relationTo: 'companies' },
  { name: 'contacts', type: 'relationship', relationTo: 'contacts', hasMany: true },
  { name: 'owner', type: 'relationship', relationTo: ['users', 'teams'] },
  { name: 'stage', type: 'select', options: [] },
  { name: 'tags', type: 'select', hasMany: true, options: [] },
  { name: 'amount', type: 'number' },
  { name: 'closeDate', type: 'date' },
] as unknown as FlattenedField[];

describe('pickRowFacts', () => {
  it("takes the first single relationship, select and number from the list view's columns", () => {
    const facts = pickRowFacts({
      fields,
      sortField: 'closeDate',
      titleField: 'name',
      views: [
        { type: 'board', defaultFields: ['name', 'amount'] },
        {
          type: 'list',
          defaultFields: [
            'name',
            'contacts',
            'owner',
            'company',
            'tags',
            'stage',
            'amount',
            'closeDate',
          ],
        },
      ],
    });

    expect(facts.map(({ field, kind }) => [field.name, kind])).toEqual([
      ['company', 'relationship'],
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
    ).toEqual(['company', 'stage', 'amount']);
    expect(
      pickRowFacts({ fields, sortField: 'stage', titleField: 'name', views }).map(
        ({ field }) => field.name,
      ),
    ).toEqual(['company', 'stage']);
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

  it("uses the widget's own fields, in their order, in place of the automatic pick", () => {
    const facts = pickRowFacts({
      fields,
      names: ['amount', 'company'],
      sortField: 'closeDate',
      titleField: 'name',
      views: [{ type: 'list', defaultFields: ['name', 'stage'] }],
    });

    expect(facts.map(({ field, kind }) => [field.name, kind])).toEqual([
      ['amount', 'number'],
      ['company', 'relationship'],
    ]);
  });

  it('skips fields a row cannot show, the title and repeats, and keeps at most three', () => {
    expect(
      pickRowFacts({
        fields,
        names: ['name', 'missing', 'tags', 'contacts', 'owner', 'closeDate', 'stage', 'stage'],
        titleField: 'name',
        views: [],
      }).map(({ field }) => field.name),
    ).toEqual(['stage']);
    expect(
      pickRowFacts({
        fields: [...fields, { name: 'probability', type: 'number' }] as FlattenedField[],
        names: ['company', 'stage', 'amount', 'probability'],
        titleField: 'name',
        views: [],
      }).map(({ field }) => field.name),
    ).toEqual(['company', 'stage', 'amount']);
  });

  it('falls back to the automatic pick when fields is empty', () => {
    expect(
      pickRowFacts({
        fields,
        names: [],
        titleField: 'name',
        views: [{ type: 'list', defaultFields: ['company', 'stage'] }],
      }).map(({ field }) => field.name),
    ).toEqual(['company', 'stage']);
  });
});

describe('formatRowDate', () => {
  const now = new Date(2026, 10, 23, 15, 0);

  it('reads a due date as Today, Tomorrow, then a short date', () => {
    expect(
      formatRowDate({ field: 'dueDate', locale: 'en-US', now, value: '2026-11-23' }),
    ).toMatchObject({ label: 'Today', overdue: false });
    expect(
      formatRowDate({ field: 'dueDate', locale: 'en-US', now, value: '2026-11-24' })?.label,
    ).toBe('Tomorrow');
    expect(
      formatRowDate({ field: 'dueDate', locale: 'en-US', now, value: '2026-12-04' })?.label,
    ).toBe('Dec 4');
    expect(
      formatRowDate({ field: 'dueDate', locale: 'en-US', now, value: '2027-01-04' })?.label,
    ).toBe('Jan 4, 2027');
  });

  it('marks a past due date overdue', () => {
    expect(
      formatRowDate({ field: 'dueDate', locale: 'en-US', now, value: '2026-11-22' }),
    ).toMatchObject({ label: 'Yesterday', overdue: true });
    expect(
      formatRowDate({ field: 'dueDate', locale: 'en-US', now, value: '2026-11-02' }),
    ).toMatchObject({ label: 'Nov 2', overdue: true });
  });

  it('reads record timestamps as time ago, never overdue', () => {
    const value = new Date(2026, 10, 23, 13, 0).toISOString();

    expect(formatRowDate({ field: 'updatedAt', locale: 'en-US', now, value })).toMatchObject({
      label: '2 hr. ago',
      overdue: false,
    });
  });

  it('shows nothing for empty or invalid values', () => {
    expect(formatRowDate({ field: 'dueDate', now, value: null })).toBeNull();
    expect(formatRowDate({ field: 'dueDate', now, value: 'soon' })).toBeNull();
    expect(formatRowDate({ field: 'name', now, value: 'Acme 2' })).toBeNull();
    expect(formatRowDate({ field: 'name', now, value: 'Project 12' })).toBeNull();
  });
});

describe('rowSelect', () => {
  const facts = pickRowFacts({
    fields,
    names: ['company', 'stage'],
    sortField: 'closeDate',
    titleField: 'name',
    views: [],
  });

  it('reads the title, the facts, the date and the done flag, and nothing else', () => {
    expect(
      rowSelect({ facts, sortField: 'closeDate', titleField: 'name', useAsDone: 'won' }),
    ).toEqual({ name: true, company: true, stage: true, closeDate: true, won: true });
  });

  it('reads both timestamps with no sort field, and the top of a nested done path', () => {
    expect(rowSelect({ facts: [], titleField: 'name', useAsDone: 'status.done' })).toEqual({
      name: true,
      createdAt: true,
      updatedAt: true,
      status: true,
    });
  });
});
