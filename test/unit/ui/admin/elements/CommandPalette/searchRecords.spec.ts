import { describe, expect, it, vi } from 'vitest';

import type { PaletteCollection } from '../../../../../../packages/ui/src/admin/elements/CommandPalette/buildPaletteModel';
import {
  buildRecordRequests,
  formatSubtitle,
  searchCollection,
} from '../../../../../../packages/ui/src/admin/elements/CommandPalette/searchRecords';

const tasks: PaletteCollection = {
  index: 'content',
  label: 'Tasks',
  searchFields: ['title', 'code'],
  slug: 'tasks',
  titleField: 'title',
};

const projects: PaletteCollection = {
  label: 'Projects',
  searchFields: ['name'],
  slug: 'projects',
  titleField: 'name',
};

const deals: PaletteCollection = {
  index: 'content',
  label: 'Deals',
  searchFields: ['name'],
  slug: 'deals',
  subtitleFields: ['companyName', 'address.region'],
  titleField: 'name',
};

const pages: PaletteCollection = {
  label: 'Pages',
  searchFields: ['title'],
  slug: 'pages',
  thumbnail: {
    field: 'hero',
    populate: { media: { mimeType: true, thumbnailURL: true, url: true } },
    select: { hero: true },
    upload: false,
  },
  titleField: 'title',
};

const media: PaletteCollection = {
  label: 'Media',
  searchFields: ['alt'],
  slug: 'media',
  thumbnail: { select: { mimeType: true, thumbnailURL: true, url: true }, upload: true },
  titleField: 'alt',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function fakeFetch(responses: { contains?: Response | Error; index?: Response | Error }) {
  return vi.fn((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = String(input).endsWith('/search') ? responses.index : responses.contains;

    if (init?.signal?.aborted) return Promise.reject(init.signal.reason as Error);

    if (response instanceof Error) return Promise.reject(response);

    return Promise.resolve(response ?? json({ docs: [] }));
  });
}

describe('buildRecordRequests', () => {
  it('builds no request for whitespace', () => {
    expect(buildRecordRequests({ apiRoute: '/api', collection: tasks, text: '   ' })).toEqual([]);
  });

  it('builds the list-search "contains" query on the search fields', () => {
    const [contains] = buildRecordRequests({
      apiRoute: '/api/',
      collection: projects,
      text: ' acm ',
    });

    const [path, search] = contains.url.split('?');

    expect(contains.init.method).toBe('GET');
    expect(path).toBe('/api/projects');
    expect(Object.fromEntries(new URLSearchParams(search))).toEqual({
      depth: '0',
      limit: '5',
      'select[name]': 'true',
      'where[or][0][name][like]': 'acm',
    });
  });

  it('adds the index request when the collection has an index', () => {
    const requests = buildRecordRequests({ apiRoute: '/api', collection: tasks, text: 'acme' });

    expect(requests.map(({ kind }) => kind)).toEqual(['contains', 'index']);

    const where = [...new URLSearchParams(requests[0].url.split('?')[1])].filter(([key]) =>
      key.startsWith('where'),
    );

    expect(Object.fromEntries(where)).toEqual({
      'where[or][0][title][like]': 'acme',
      'where[or][1][code][like]': 'acme',
    });

    expect(requests[1].url).toBe('/api/tasks/search');
    expect(requests[1].init.method).toBe('POST');
    expect(JSON.parse(requests[1].init.body as string)).toEqual({
      index: 'content',
      limit: 5,
      query: { text: 'acme' },
      select: { title: true },
    });
  });
});

describe('buildRecordRequests with subtitles and thumbnails', () => {
  it('selects subtitle fields on both paths and never matches on them', () => {
    const [contains, index] = buildRecordRequests({
      apiRoute: '/api',
      collection: deals,
      text: 'renewal',
    });

    expect(Object.fromEntries(new URLSearchParams(contains.url.split('?')[1]))).toEqual({
      depth: '0',
      limit: '5',
      'select[address][region]': 'true',
      'select[companyName]': 'true',
      'select[name]': 'true',
      'where[or][0][name][like]': 'renewal',
    });
    expect(JSON.parse(index.init.body as string)).toEqual({
      index: 'content',
      limit: 5,
      query: { text: 'renewal' },
      select: { address: { region: true }, companyName: true, name: true },
    });
  });

  it("loads a thumbnail collection's image in the same request, at depth 1", () => {
    const requests = buildRecordRequests({ apiRoute: '/api', collection: pages, text: 'pricing' });

    expect(requests).toHaveLength(1);
    expect(
      JSON.parse(
        buildRecordRequests({
          apiRoute: '/api',
          collection: { ...pages, index: 'content' },
          text: 'pricing',
        })[1].init.body as string,
      ),
    ).toMatchObject({
      depth: 1,
      populate: { media: { mimeType: true, thumbnailURL: true, url: true } },
    });
    expect(Object.fromEntries(new URLSearchParams(requests[0].url.split('?')[1]))).toEqual({
      depth: '1',
      limit: '5',
      'populate[media][mimeType]': 'true',
      'populate[media][thumbnailURL]': 'true',
      'populate[media][url]': 'true',
      'select[hero]': 'true',
      'select[title]': 'true',
      'where[or][0][title][like]': 'pricing',
    });

    const [, index] = buildRecordRequests({
      apiRoute: '/api',
      collection: { ...media, index: 'content' },
      text: 'logo',
    });

    expect(JSON.parse(index.init.body as string)).toMatchObject({
      depth: 1,
      select: { alt: true, mimeType: true, thumbnailURL: true, url: true },
    });
  });
});

describe('formatSubtitle', () => {
  it.each([
    ['joins values in order', { a: 'Harbor', b: 'West region' }, 'Harbor · West region'],
    ['skips blank, null and missing values', { a: '  ', b: null, c: 'East' }, 'East'],
    ['shows numbers, zero included', { a: 0, b: 12 }, '0 · 12'],
    ['joins hasMany values with commas', { a: ['Harbor', '', 'Aspen'], b: [] }, 'Harbor, Aspen'],
    ['ignores objects and raw relation values', { a: { id: 4 }, b: true }, undefined],
    ['gives no line when every value is empty', { a: '', b: [null] }, undefined],
  ])('%s', (_, doc, expected) => {
    expect(formatSubtitle(doc, ['a', 'b', 'c'], 'Renewal')).toBe(expected);
  });

  it('reads a dot path into a group', () => {
    expect(formatSubtitle({ address: { region: 'West' } }, ['address.region'], 'Renewal')).toBe(
      'West',
    );
  });

  it('hides a line that repeats the title', () => {
    expect(formatSubtitle({ a: ' renewal ' }, ['a'], 'Renewal')).toBeUndefined();
    expect(formatSubtitle({ a: 'Renewal', b: 'East' }, ['a', 'b'], 'Renewal')).toBe(
      'Renewal · East',
    );
  });
});

describe('searchCollection', () => {
  it('keeps two identical titles apart by id, each with its own subtitle, on both paths', async () => {
    const fetch = fakeFetch({
      contains: json({
        docs: [
          { address: { region: 'West region' }, companyName: 'Harbor', id: 1, name: 'Renewal' },
        ],
      }),
      index: json({
        hits: [
          {
            doc: {
              address: { region: 'West region' },
              companyName: 'Harbor',
              id: 1,
              name: 'Renewal',
            },
          },
          {
            doc: {
              address: { region: 'East region' },
              companyName: 'Aspen',
              id: 2,
              name: 'Renewal',
            },
          },
          { doc: { address: {}, companyName: null, id: 3, name: 'Renewal' } },
        ],
      }),
    });

    await expect(
      searchCollection({ apiRoute: '/api', collection: deals, fetch, text: 'renewal' }),
    ).resolves.toEqual([
      { id: 1, subtitle: 'Harbor · West region', title: 'Renewal' },
      { id: 2, subtitle: 'Aspen · East region', title: 'Renewal' },
      { id: 3, title: 'Renewal' },
    ]);
  });

  it('gives each record its image URL, and none without a loaded image', async () => {
    const image = {
      mimeType: 'image/png',
      thumbnailURL: '/media/hero-300.png',
      url: '/media/hero.png',
    };

    const fetch = fakeFetch({
      contains: json({
        docs: [
          { hero: image, id: 1, title: 'Pricing' },
          { hero: 7, id: 2, title: 'Pricing' },
          { hero: null, id: 3, title: 'About' },
          { hero: { mimeType: 'application/pdf', url: '/media/a.pdf' }, id: 4, title: 'Terms' },
          { id: 5, mimeType: 'image/png', title: 'Own fields', url: '/x.png' },
        ],
      }),
    });

    await expect(
      searchCollection({ apiRoute: '/api', collection: pages, fetch, text: 'p' }),
    ).resolves.toEqual([
      { id: 1, thumbnailURL: '/media/hero-300.png', title: 'Pricing' },
      { id: 2, title: 'Pricing' },
      { id: 3, title: 'About' },
      { id: 4, title: 'Terms' },
      { id: 5, title: 'Own fields' },
    ]);
  });

  it("shows an upload collection's own file", async () => {
    const fetch = fakeFetch({
      contains: json({
        docs: [
          {
            alt: 'Logo',
            id: 'a',
            mimeType: 'image/png',
            thumbnailURL: '/logo-t.png',
            url: '/logo.png',
          },
          { alt: 'Brief', id: 'b', mimeType: 'application/pdf', url: '/brief.pdf' },
        ],
      }),
    });

    await expect(
      searchCollection({ apiRoute: '/api', collection: media, fetch, text: 'l' }),
    ).resolves.toEqual([
      { id: 'a', thumbnailURL: '/logo-t.png', title: 'Logo' },
      { id: 'b', title: 'Brief' },
    ]);
  });

  it('sends nothing for whitespace', async () => {
    const fetch = fakeFetch({});

    await expect(
      searchCollection({ apiRoute: '/api', collection: tasks, fetch, text: ' ' }),
    ).resolves.toEqual([]);

    expect(fetch).not.toHaveBeenCalled();
  });

  it('puts "contains" matches first, drops duplicates and caps at 5', async () => {
    const fetch = fakeFetch({
      contains: json({
        docs: [
          { id: 1, title: 'Acme' },
          { id: 2, title: '' },
        ],
      }),
      index: json({
        hits: [1, 3, 4, 5, 6, 7].map((id) => ({ doc: { id, title: `Hit ${id}` }, score: 1 })),
      }),
    });

    await expect(
      searchCollection({ apiRoute: '/api', collection: tasks, fetch, text: 'acme' }),
    ).resolves.toEqual([
      { id: 1, title: 'Acme' },
      { id: 2, title: '2' },
      { id: 3, title: 'Hit 3' },
      { id: 4, title: 'Hit 4' },
      { id: 5, title: 'Hit 5' },
    ]);
  });

  it('keeps "contains" results when only the index request fails', async () => {
    const fetch = fakeFetch({
      contains: json({ docs: [{ id: 'a', title: 'Acme' }] }),
      index: json({ errors: [] }, 400),
    });

    await expect(
      searchCollection({ apiRoute: '/api', collection: tasks, fetch, text: 'acme' }),
    ).resolves.toEqual([{ id: 'a', title: 'Acme' }]);
  });

  it('rejects when every request fails', async () => {
    const fetch = fakeFetch({
      contains: json({ errors: [] }, 403),
      index: new TypeError('network'),
    });

    await expect(
      searchCollection({ apiRoute: '/api', collection: tasks, fetch, text: 'acme' }),
    ).rejects.toThrow('/api/tasks?');
  });

  it('passes the abort signal through and rejects once aborted', async () => {
    const controller = new AbortController();
    const fetch = fakeFetch({});

    controller.abort();

    await expect(
      searchCollection({
        apiRoute: '/api',
        collection: projects,
        fetch,
        signal: controller.signal,
        text: 'acme',
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(fetch.mock.calls[0][1]?.signal).toBe(controller.signal);
  });
});
