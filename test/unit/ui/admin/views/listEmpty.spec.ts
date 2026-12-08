import type { PayloadRequest, SanitizedCollectionConfig } from 'payload';
import { describe, expect, it } from 'vitest';

import {
  describeWhere,
  hasConditions,
  resolveListEmpty,
  wherePaths,
} from '../../../../../packages/ui/src/admin/views/List/listEmpty.js';

const tasks = {
  fields: [
    { name: 'title', type: 'text' },
    {
      label: 'Status',
      name: 'status',
      options: [
        { label: 'To do', value: 'todo' },
        { label: 'Done', value: 'done' },
      ],
      type: 'select',
    },
    { name: 'completed', type: 'checkbox' },
    { name: 'dueDate', type: 'date' },
    { name: 'assignee', relationTo: 'users', type: 'relationship' },
  ],
  slug: 'tasks',
} as unknown as SanitizedCollectionConfig;

function request(count = 0): PayloadRequest {
  return {
    i18n: { language: 'en', t: (key: string) => key },
    payload: {
      collections: { users: { config: { admin: { useAsTitle: 'name' }, slug: 'users' } } },
      count: () => Promise.resolve({ totalDocs: count }),
      find: () => Promise.resolve({ docs: [{ id: 2, name: 'Ana' }] }),
    },
    user: { collection: 'users', id: 1 },
  } as unknown as PayloadRequest;
}

describe('hasConditions and wherePaths', () => {
  it('reads conditions through Payload builder groups', () => {
    const where = { or: [{ and: [{ status: { equals: 'done' } }, { title: { like: 'a' } }] }] };

    expect(hasConditions(where)).toBe(true);
    expect(hasConditions({ or: [{ and: [] }] })).toBe(false);
    expect(hasConditions(undefined)).toBe(false);
    expect(wherePaths(where)).toEqual(['status', 'title']);
  });
});

describe('describeWhere', () => {
  it('words each filter with field labels, operator words and option labels', async () => {
    const where = {
      or: [
        {
          and: [
            { status: { equals: 'done' } },
            { completed: { equals: 'true' } },
            { title: { not_like: 'draft' } },
            { dueDate: { exists: 'false' } },
          ],
        },
      ],
    };

    expect(await describeWhere(where, tasks, request())).toEqual([
      "Status is Done and Completed is checked and Title doesn't contain draft and Due Date is empty",
    ]);
  });

  it('names the signed-in user "me" and other records by their title', async () => {
    expect(await describeWhere({ assignee: { in: ['1', '2'] } }, tasks, request())).toEqual([
      'Assignee is any of me, Ana',
    ]);
  });

  it('joins groups with "or"', async () => {
    const where = {
      or: [{ and: [{ status: { equals: 'todo' } }] }, { and: [{ status: { equals: 'done' } }] }],
    };

    expect(await describeWhere(where, tasks, request())).toEqual([
      'Status is To do or Status is Done',
    ]);
  });
});

describe('resolveListEmpty', () => {
  it("says search first, then the person's filters, then the view filter, then none", async () => {
    const req = request(3);
    const where = { status: { equals: 'done' } };

    expect(
      await resolveListEmpty({ collectionConfig: tasks, query: { search: ' zz ' }, req }),
    ).toEqual({
      reason: 'search',
      search: 'zz',
    });
    expect(await resolveListEmpty({ collectionConfig: tasks, query: { where }, req })).toEqual({
      filters: ['Status is Done'],
      reason: 'filters',
    });
    expect(
      await resolveListEmpty({ collectionConfig: tasks, query: {}, req, viewFilter: where }),
    ).toEqual({
      reason: 'filters',
      viewFilters: ['Status is Done'],
    });
    expect(
      await resolveListEmpty({
        collectionConfig: tasks,
        query: {},
        req: request(0),
        viewFilter: where,
      }),
    ).toEqual({ reason: 'none' });
    expect(await resolveListEmpty({ collectionConfig: tasks, query: {}, req })).toEqual({
      reason: 'none',
    });
  });
});
