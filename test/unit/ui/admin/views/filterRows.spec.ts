import * as qs from 'qs-esm';
import { describe, expect, it } from 'vitest';

import {
  changeField,
  changeOperator,
  countFilters,
  type FilterKind,
  filterKind,
  newRow,
  OPERATORS,
  rowWhere,
  stateWhere,
  whereState,
} from '../../../../../packages/ui/src/admin/views/controls/filterRows.js';

const kinds: Record<string, FilterKind> = {
  assignee: 'relationship',
  done: 'checkbox',
  due: 'date',
  estimate: 'number',
  points: 'number',
  status: 'select',
  title: 'text',
};

const kindOf = (field: string) => kinds[field];

const throughUrl = (where: unknown) =>
  (qs.parse(qs.stringify({ where }), { depth: 10 }) as { where: unknown }).where;

describe('filter rows', () => {
  it('offers operators in words, never Payload names', () => {
    expect(filterKind('radio')).toBe('select');
    expect(filterKind('upload')).toBe('relationship');
    expect(filterKind('blocks')).toBeUndefined();
    expect(OPERATORS.select.map(({ label }) => label)).toEqual([
      'is',
      'is not',
      'is any of',
      'is none of',
      'is empty',
      'is not empty',
    ]);
    expect(OPERATORS.text.map(({ label }) => label)).toContain("doesn't contain");
    expect(OPERATORS.checkbox.map(({ label }) => label)).toEqual(['is checked', 'is not checked']);
    expect(
      Object.values(OPERATORS)
        .flat()
        .map(({ label }) => label),
    ).not.toContain('in');
  });

  it('leaves a row without a value out of the query', () => {
    expect(rowWhere(newRow('status', 'select'), 'select')).toBeUndefined();
    expect(rowWhere({ field: 'title', operator: 'contains', value: '' }, 'text')).toBeUndefined();
    expect(
      stateWhere(
        {
          conjunction: 'and',
          rows: [newRow('status', 'select'), { field: 'done', operator: 'checked' }],
        },
        kindOf,
      ),
    ).toEqual({ and: [{ done: { equals: true } }] });
    expect(
      stateWhere({ conjunction: 'and', rows: [newRow('title', 'text')] }, kindOf),
    ).toBeUndefined();
  });

  it('keeps empty values for negative operators, as Airtable does', () => {
    expect(rowWhere({ field: 'assignee', operator: 'isNot', value: 7 }, 'relationship')).toEqual({
      or: [{ assignee: { not_equals: 7 } }, { assignee: { exists: false } }],
    });
    expect(rowWhere({ field: 'status', operator: 'none', value: ['done'] }, 'select')).toEqual({
      or: [{ status: { not_in: ['done'] } }, { status: { exists: false } }],
    });
    expect(rowWhere({ field: 'done', operator: 'unchecked' }, 'checkbox')).toEqual({
      or: [{ done: { not_equals: true } }, { done: { exists: false } }],
    });
    expect(rowWhere({ field: 'status', operator: 'is', value: 'done' }, 'select')).toEqual({
      status: { equals: 'done' },
    });
  });

  it('writes one and/or for every row and reads it back', () => {
    const state = {
      conjunction: 'or' as const,
      rows: [
        { field: 'title', operator: 'contains' as const, value: 'quote' },
        { field: 'points', operator: 'gte' as const, value: '3' },
        { field: 'assignee', operator: 'isNot' as const, value: 7 },
        { field: 'due', operator: 'on' as const, value: '2026-06-15' },
        { field: 'due', operator: 'after' as const, value: '2026-06-20' },
        { field: 'status', operator: 'empty' as const },
      ],
    };

    const where = stateWhere(state, kindOf);

    expect((where as { or: unknown[] }).or.slice(0, 2)).toEqual([
      { title: { like: 'quote' } },
      { points: { greater_than_equal: 3 } },
    ]);
    expect(whereState(JSON.parse(JSON.stringify(where)), kindOf)).toEqual({
      conjunction: 'or',
      rows: state.rows.map((row) => (row.field === 'points' ? { ...row, value: 3 } : row)),
    });
  });

  it("reads Payload's own or-of-and shape and keeps what it can't show as a row", () => {
    const one = { or: [{ and: [{ title: { like: 'a' } }, { status: { equals: 'done' } }] }] };

    expect(whereState(one, kindOf)).toEqual({
      conjunction: 'and',
      rows: [
        { field: 'title', operator: 'contains', value: 'a' },
        { field: 'status', operator: 'is', value: 'done' },
      ],
    });

    const mixed = {
      or: [
        { and: [{ title: { like: 'a' } }, { done: { equals: true } }] },
        { and: [{ points: { equals: 1 } }] },
      ],
    };

    const state = whereState(mixed, kindOf);

    expect(state.conjunction).toBe('or');
    expect(state.rows[0]?.raw).toEqual(mixed.or[0]);
    expect(stateWhere(state, kindOf)).toEqual({
      or: [mixed.or[0], { points: { equals: 1 } }],
    });
    expect(countFilters(mixed, kindOf)).toBe(3);
    expect(countFilters(undefined, kindOf)).toBe(0);
  });

  it('counts every condition inside nested and/or groups and multi-field objects', () => {
    expect(
      countFilters(
        {
          or: [
            { and: [{ title: { like: 'a' } }, { title: { like: 'b' } }] },
            { and: [{ title: { like: 'c' } }] },
          ],
        },
        kindOf,
      ),
    ).toBe(3);
    expect(countFilters({ points: { equals: 2 }, title: { like: 'a' } }, kindOf)).toBe(2);
    expect(
      countFilters(
        { or: [{ and: [{ or: [{ title: { like: 'a' } }, { done: { equals: true } }] }] }] },
        kindOf,
      ),
    ).toBe(2);
  });

  it('keeps the operator when the new field has it, and turns values into lists and back', () => {
    expect(
      changeField({ field: 'status', operator: 'isNot', value: 'x' }, 'assignee', 'relationship'),
    ).toEqual({
      field: 'assignee',
      operator: 'isNot',
    });
    expect(
      changeField({ field: 'status', operator: 'any', value: ['x'] }, 'done', 'checkbox'),
    ).toEqual({
      field: 'done',
      operator: 'checked',
    });
    expect(changeOperator({ field: 'status', operator: 'is', value: 'x' }, 'any')).toEqual({
      field: 'status',
      operator: 'any',
      value: ['x'],
    });
    expect(changeOperator({ field: 'status', operator: 'any', value: ['x', 'y'] }, 'is')).toEqual({
      field: 'status',
      operator: 'is',
      value: 'x',
    });
    expect(changeOperator({ field: 'status', operator: 'is', value: 'x' }, 'empty')).toEqual({
      field: 'status',
      operator: 'empty',
    });
  });

  describe('filters read back from a URL', () => {
    it('keeps a condition on a field the builder cannot filter as a Custom filter', () => {
      const shared = throughUrl({
        or: [{ and: [{ 'author.name': { equals: 'Ana' } }, { title: { like: 'x' } }] }],
      });

      expect(JSON.stringify(stateWhere(whereState(shared, kindOf), kindOf))).toContain(
        'author.name',
      );
      expect(countFilters(shared, kindOf)).toBe(2);
      expect(stateWhere(whereState({ body: { like: 'foo' } }, kindOf), kindOf)).toEqual({
        and: [{ body: { like: 'foo' } }],
      });
    });

    it("keeps a condition whose operator doesn't fit the field as a Custom filter", () => {
      const where = throughUrl({ estimate: { in: '1,2' } });

      expect(stateWhere(whereState(where, kindOf), kindOf)).toEqual({ and: [where] });
    });

    it('reads negative rows back as rows after qs turns their values into strings', () => {
      const notContains = {
        conjunction: 'and' as const,
        rows: [{ field: 'title', operator: 'notContains' as const, value: 'x' }],
      };

      const unchecked = {
        conjunction: 'and' as const,
        rows: [{ field: 'done', operator: 'unchecked' as const }],
      };

      expect(whereState(throughUrl(stateWhere(notContains, kindOf)), kindOf).rows).toEqual(
        notContains.rows,
      );
      expect(whereState(throughUrl(stateWhere(unchecked, kindOf)), kindOf).rows).toEqual(
        unchecked.rows,
      );
    });

    it("keeps Payload's contains as contains, since like matches each word separately", () => {
      const where = { title: { contains: 'foo bar' } };

      expect(stateWhere(whereState(where, kindOf), kindOf)).toEqual({ and: [where] });
    });
  });
});
