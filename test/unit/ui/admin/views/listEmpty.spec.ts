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
    { name: 'owner', relationTo: ['users', 'teams'], type: 'relationship' },
  ],
  slug: 'tasks',
} as unknown as SanitizedCollectionConfig;

function request(
  count = 0,
  find: (args: { collection: string }) => Promise<unknown> = () =>
    Promise.resolve({ docs: [{ id: 2, name: 'Ana' }] }),
): PayloadRequest {
  return {
    i18n: { language: 'en', t: (key: string) => key },
    payload: {
      collections: {
        teams: { config: { admin: { useAsTitle: 'name' }, slug: 'teams' } },
        users: { config: { admin: { useAsTitle: 'name' }, slug: 'users' } },
      },
      count: () => Promise.resolve({ totalDocs: count }),
      find,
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

  it('keeps and/or nesting', async () => {
    expect(
      await describeWhere(
        {
          or: [{ title: { equals: 'a' } }, { title: { equals: 'b' } }],
          status: { equals: 'done' },
        },
        tasks,
        request(),
      ),
    ).toEqual(['(Title is a or Title is b) and Status is Done']);

    expect(
      await describeWhere(
        {
          and: [
            { or: [{ status: { equals: 'todo' } }, { status: { equals: 'done' } }] },
            { title: { equals: 'x' } },
          ],
        },
        tasks,
        request(),
      ),
    ).toEqual(['(Status is To do or Status is Done) and Title is x']);

    expect(
      await describeWhere(
        {
          or: [
            { and: [{ status: { equals: 'done' } }, { title: { like: 'a' } }] },
            { and: [{ status: { equals: 'todo' } }] },
          ],
        },
        tasks,
        request(),
      ),
    ).toEqual(['(Status is Done and Title contains a) or Status is To do']);
  });

  it('names a polymorphic relationship by its title in its own collection', async () => {
    const find = ({ collection }: { collection: string }) =>
      Promise.resolve({ docs: collection === 'teams' ? [{ id: 5, name: 'Ops' }] : [] });

    expect(
      await describeWhere(
        {
          or: [
            { owner: { equals: { relationTo: 'teams', value: 5 } } },
            { owner: { equals: { relationTo: 'users', value: 1 } } },
          ],
        },
        tasks,
        request(0, find),
      ),
    ).toEqual(['Owner is Ops or Owner is me']);
  });

  it('falls back to ids when the person cannot read the related collection', async () => {
    const forbidden = Object.assign(new Error('You are not allowed to perform this action.'), {
      name: 'Forbidden',
      status: 403,
    });

    expect(
      await describeWhere(
        { assignee: { in: ['1', '7'] } },
        tasks,
        request(0, () => Promise.reject(forbidden)),
      ),
    ).toEqual(['Assignee is any of me, 7']);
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
    expect(
      await resolveListEmpty({ collectionConfig: tasks, query: { search: 'zz', where }, req }),
    ).toEqual({ filters: ['Status is Done'], reason: 'search', search: 'zz' });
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
