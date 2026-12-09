import type { ClientCollectionConfig } from 'payload';
import { mergeListSearchAndWhere } from 'payload/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  buildViewSearchWhere,
  VIEW_SEARCH_HIT_LIMIT,
} from '../../../../../packages/ui/src/admin/views/records/viewSearch.js';

const collectionConfig = {
  slug: 'tasks',
  admin: { listSearchableFields: ['title', 'key'], useAsTitle: 'title' },
} as unknown as ClientCollectionConfig;

const contains = {
  or: [{ title: { like: 'pricing' } }, { key: { like: 'pricing' } }],
};

function respond(body: unknown, ok = true) {
  return vi.fn(() => Promise.resolve({ json: () => Promise.resolve(body), ok } as Response));
}

describe('buildViewSearchWhere', () => {
  it('adds nothing without a search', async () => {
    const fetch = respond({ hits: [] });

    expect(
      await buildViewSearchWhere({ apiRoute: '/api', collectionConfig, fetch, search: '  ' }),
    ).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("builds the same contains clause as the list's search", async () => {
    const where = await buildViewSearchWhere({
      apiRoute: '/api',
      collectionConfig,
      search: ' pricing ',
    });

    expect(where).toEqual(contains);
    expect(where).toEqual(mergeListSearchAndWhere({ collectionConfig, search: 'pricing' }));
  });

  it("ORs the lexical index's ranked ids into contains", async () => {
    const fetch = respond({ hits: [{ doc: { id: 4 } }, { doc: { id: 9 } }] });
    const where = await buildViewSearchWhere({
      apiRoute: '/api/',
      collectionConfig,
      fetch,
      index: 'content',
      search: 'pricing',
    });

    expect(where).toEqual({ or: [...contains.or, { id: { in: [4, 9] } }] });

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];

    expect(url).toBe('/api/tasks/search');
    expect(JSON.parse(String(init.body))).toEqual({
      index: 'content',
      limit: VIEW_SEARCH_HIT_LIMIT,
      query: { text: 'pricing' },
      select: { id: true },
    });
  });

  it('falls back to contains alone when the index request fails', async () => {
    const failed = respond({}, false);
    const thrown = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));

    for (const fetch of [failed, thrown]) {
      expect(
        await buildViewSearchWhere({
          apiRoute: '/api',
          collectionConfig,
          fetch,
          index: 'content',
          search: 'pricing',
        }),
      ).toEqual(contains);
    }
  });

  it('rethrows an abort so a stale search never applies', async () => {
    const controller = new AbortController();
    const fetch = vi.fn(() => {
      controller.abort();

      return Promise.reject(new DOMException('aborted', 'AbortError'));
    });

    await expect(
      buildViewSearchWhere({
        apiRoute: '/api',
        collectionConfig,
        fetch,
        index: 'content',
        search: 'pricing',
        signal: controller.signal,
      }),
    ).rejects.toThrow('aborted');
  });

  it('searches useAsTitle when the collection lists no fields', async () => {
    expect(
      await buildViewSearchWhere({
        apiRoute: '/api',
        collectionConfig: {
          slug: 'tasks',
          admin: { useAsTitle: 'name' },
        } as unknown as ClientCollectionConfig,
        search: 'acm',
      }),
    ).toEqual({ or: [{ name: { like: 'acm' } }] });
  });
});
