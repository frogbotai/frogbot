import { describe, expect, it } from 'vitest';

import {
  newRecordData,
  whereDefaults,
} from '../../../../../packages/ui/src/admin/views/groups/whereDefaults.js';

const any = () => ({ hasMany: false });

describe('whereDefaults', () => {
  it('takes equals and a one-value in', () => {
    expect(whereDefaults({ priority: { equals: 'high' }, status: { in: ['todo'] } }, any)).toEqual({
      priority: 'high',
      status: 'todo',
    });
  });

  it('reads a one-value in written as a URL string', () => {
    expect(whereDefaults({ status: { in: 'todo' } }, any)).toEqual({ status: 'todo' });
  });

  it('skips an in with two values and other operators', () => {
    expect(
      whereDefaults(
        {
          amount: { greater_than: 5 },
          notes: { like: 'x' },
          status: { in: ['todo', 'done'] },
        },
        any,
      ),
    ).toEqual({});
  });

  it('walks and and or written in capitals, as Payload does', () => {
    expect(whereDefaults({ AND: [{ priority: { equals: 'high' } }] }, any)).toEqual({
      priority: 'high',
    });
    expect(whereDefaults({ OR: [{ status: { equals: 'todo' } }] }, any)).toEqual({
      status: 'todo',
    });
  });

  it('walks nested and groups', () => {
    expect(
      whereDefaults(
        { and: [{ status: { equals: 'todo' } }, { and: [{ priority: { equals: 'low' } }] }] },
        any,
      ),
    ).toEqual({ priority: 'low', status: 'todo' });
  });

  it('skips an or with two usable conditions, but takes an or with one', () => {
    expect(
      whereDefaults(
        { or: [{ priority: { equals: 'high' } }, { priority: { equals: 'low' } }] },
        any,
      ),
    ).toEqual({});

    expect(
      whereDefaults(
        { or: [{ priority: { equals: 'high' } }, { amount: { greater_than: 1 } }] },
        any,
      ),
    ).toEqual({ priority: 'high' });
  });

  it('leaves out fields the person cannot set', () => {
    expect(
      whereDefaults({ owner: { equals: 1 }, status: { equals: 'todo' } }, (path) =>
        path === 'owner' ? undefined : { hasMany: false },
      ),
    ).toEqual({ status: 'todo' });
  });

  it('nests dot paths and wraps hasMany values in a list', () => {
    expect(
      whereDefaults({ 'meta.kind': { equals: 'a' }, tags: { equals: 't1' } }, (path) => ({
        hasMany: path === 'tags',
      })),
    ).toEqual({ meta: { kind: 'a' }, tags: ['t1'] });
  });
});

describe('newRecordData', () => {
  it('lets the group win over a filter on the same field', () => {
    expect(
      newRecordData({
        field: any,
        group: { status: 'todo' },
        title: { path: 'title', value: 'Write tests' },
        where: { and: [{ status: { equals: 'done' } }, { priority: { equals: 'high' } }] },
      }),
    ).toEqual({ priority: 'high', status: 'todo', title: 'Write tests' });
  });

  it('keeps the filter value with no group', () => {
    expect(newRecordData({ field: any, where: { priority: { equals: 'high' } } })).toEqual({
      priority: 'high',
    });
  });

  it("prefills both conditions of the filter builder's one or-branch", () => {
    const where = {
      or: [{ and: [{ status: { equals: 'done' } }, { priority: { equals: 'high' } }] }],
    };

    expect(whereDefaults(where as never, () => ({ hasMany: false }))).toEqual({
      priority: 'high',
      status: 'done',
    });
  });
});
