import { describe, expect, it, vi } from 'vitest';

import { buildGroupWhere } from '../../../../../packages/ui/src/admin/views/groups/keys.js';
import { findRecords } from '../../../../../packages/ui/src/admin/views/records/findRecords.js';

const ids = Array.from(
  { length: 1000 },
  (_, index) => `66f0c0ffee${String(index).padStart(14, '0')}`,
);

function capture() {
  const fetch = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve({ json: () => Promise.resolve({ docs: [] }), ok: true } as Response),
  );

  return fetch;
}

describe('findRecords', () => {
  it('sends the query in a POST body with the GET override, never in the URL', async () => {
    const fetch = capture();

    await findRecords({
      api: '/api',
      collectionSlug: 'tasks',
      fetch,
      query: { depth: 1, where: { title: { like: 'standup' } } },
    });

    const [url, init] = fetch.mock.calls[0];

    expect(url).toBe('/api/tasks');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-HTTP-Method-Override': 'GET',
    });
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      depth: '1',
      'where[title][like]': 'standup',
    });
  });

  it('keeps 1000 ranked ids, the column clause, sort and page under the 1000-parameter parse limit', async () => {
    const fetch = capture();

    await findRecords({
      api: '/api',
      collectionSlug: 'tasks',
      fetch,
      query: {
        limit: 5,
        page: 2,
        sort: '_order',
        where: buildGroupWhere(
          { or: [{ title: { like: 'standup' } }, { id: { in: ids } }] },
          'status',
          'todo',
        ),
      },
    });

    const params = new URLSearchParams(String(fetch.mock.calls[0][1]?.body));

    expect([...params.keys()].length).toBeLessThan(10);
    expect(params.get('where[and][0][or][1][id][in]')?.split(',')).toEqual(ids);
    expect(params.get('where[and][1][status][equals]')).toBe('todo');
    expect(params.get('sort')).toBe('_order');
    expect(params.get('page')).toBe('2');
  });

  it('leaves a list with a comma in a value, or an empty list, as separate entries', async () => {
    const fetch = capture();

    await findRecords({
      api: '/api',
      collectionSlug: 'tasks',
      fetch,
      query: { where: { and: [{ tag: { in: ['a,b', 'c'] } }, { id: { not_in: [] } }] } },
    });

    const params = new URLSearchParams(String(fetch.mock.calls[0][1]?.body));

    expect(params.get('where[and][0][tag][in][0]')).toBe('a,b');
    expect(params.get('where[and][0][tag][in][1]')).toBe('c');
  });

  it('throws on a failed response', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve({ ok: false, statusText: 'Request Header Fields Too Large' } as Response),
    );

    await expect(
      findRecords({ api: '/api', collectionSlug: 'tasks', fetch, query: {} }),
    ).rejects.toThrow('Request Header Fields Too Large');
  });
});
