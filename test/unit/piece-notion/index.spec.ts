import type { FrogBotRequest } from 'frogbot';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import { pieceConformance } from '../../../packages/frogbot/src/pieces/conformance.js';
import {
  pieceActionDefinition,
  pieceFactoryDefinition,
} from '../../../packages/frogbot/src/pieces/definePiece.js';
import { pieceCapabilities } from '../../../packages/frogbot/src/pieces/types.js';
import { createNotion } from '../../../packages/pieces/piece-notion/src/index.js';
import {
  newComment,
  newDatabaseItem,
  updatedDatabaseItem,
  updatedPage,
} from '../../../packages/pieces/piece-notion/src/triggers/polling.js';

const { triggers = [] } = pieceFactoryDefinition(createNotion);
const auth = { accessToken: 'secret_test' };
const page = {
  object: 'page',
  id: 'page1',
  created_time: '2026-09-13T10:00:00.000Z',
  last_edited_time: '2026-09-13T11:00:00.000Z',
  in_trash: false,
  url: 'https://www.notion.so/Task-Alpha-page1',
  properties: { Name: { type: 'title', title: [{ plain_text: 'Task Alpha' }] } },
};

const dataSource = {
  object: 'data_source',
  id: 'source1',
  properties: { Name: { id: 'title', type: 'title' }, Done: { id: 'a%3Bb', type: 'checkbox' } },
};

const markdown = {
  object: 'page_markdown',
  id: 'page1',
  markdown:
    '# SOP\n<page url="https://www.notion.so/Child-0123456789abcdef0123456789abcdef">Child</page>',
  truncated: false,
  unknown_block_ids: [],
};

const comment = { object: 'comment', id: 'comment1', created_time: '2026-09-13T10:00:00.000Z' };

function response(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function notionResponse(url: URL, init: RequestInit): Response {
  if (url.pathname === '/v1/users/me') {
    return response({ object: 'user', id: 'user1', name: 'Ada' });
  }

  if (url.pathname === '/v1/comments' && init.method === 'POST') return response(comment);
  if (url.pathname === '/v1/comments') {
    return response({ object: 'list', results: [comment], has_more: false, next_cursor: null });
  }

  if (url.pathname.endsWith('/children')) {
    return response({
      object: 'list',
      results: [{ object: 'block', id: 'block1' }],
      has_more: false,
      next_cursor: null,
    });
  }

  if (url.pathname.endsWith('/query')) {
    return response({ object: 'list', results: [page], has_more: false, next_cursor: null });
  }

  if (url.pathname === '/v1/search') {
    return response({ object: 'list', results: [page], has_more: false, next_cursor: null });
  }

  if (url.pathname === '/v1/data_sources/source1') return response(dataSource);
  if (url.pathname.startsWith('/v1/data_sources/')) {
    return response({ object: 'error', code: 'object_not_found', message: 'missing' }, 404);
  }

  if (url.pathname.startsWith('/v1/databases/')) {
    return response({ object: 'database', id: 'database1', data_sources: [{ id: 'source1' }] });
  }

  if (url.pathname.endsWith('/markdown')) return response(markdown);

  if (url.pathname === '/v1/pages' || url.pathname.startsWith('/v1/pages/')) {
    return response(page);
  }

  if (url.pathname === '/v1/custom') return response({ ok: true });

  return response({ message: 'not found' }, 404);
}

function blockChildrenResponse(url: URL): Response {
  if (url.pathname.endsWith('/root/children') && !url.searchParams.has('start_cursor')) {
    return response({
      object: 'list',
      results: [{ object: 'block', id: 'parent', has_children: true }],
      has_more: true,
      next_cursor: 'next',
    });
  }

  if (url.pathname.endsWith('/root/children')) {
    return response({
      object: 'list',
      results: [{ object: 'block', id: 'leaf', has_children: false }],
      has_more: false,
      next_cursor: null,
    });
  }

  return response({
    object: 'list',
    results: [{ object: 'block', id: 'child', has_children: true }],
    has_more: false,
    next_cursor: null,
  });
}

function installTransport() {
  const requests: Array<{ url: URL; init: RequestInit }> = [];
  const transport = vi.fn((input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));

    requests.push({ url, init });

    return Promise.resolve(notionResponse(url, init));
  });

  vi.stubGlobal('fetch', transport);

  return { requests, transport };
}

function request() {
  const piece = createNotion({ auth });
  const req = {
    signal: new AbortController().signal,
    user: null,
    frogbot: {
      config: { pieces: { instances: [piece] } },
      connections: { resolvePieceCredential: vi.fn().mockResolvedValue({ auth, key: piece }) },
    },
  } as unknown as FrogBotRequest;

  return { piece, req };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('native Notion', () => {
  it('maps stored OAuth tokens without enabling sign-in', () => {
    const oauthPiece = createNotion({ oauth: { clientId: 'client', clientSecret: 'secret' } });
    const definition = pieceFactoryDefinition(createNotion);

    expect(definition.oauth).toMatchObject({
      tokenEndpointAuthMethod: 'client_secret_basic',
    });
    expect(definition.oauth?.toAuth?.({ tokens: { access_token: 'stored' } })).toEqual({
      accessToken: 'stored',
    });
    expect(definition.oauth?.account).toBeUndefined();
    expect(oauthPiece[pieceCapabilities]).toMatchObject({ signIn: false });
  });

  it('executes all action transports through conformance', async () => {
    const { transport } = installTransport();

    await pieceConformance(createNotion, {
      factoryOptions: { auth },
      actions: [
        {
          slug: 'listDatabases',
          input: {},
          expect: {
            result: {
              success: true,
              data: [page],
              pagination: { count: 1, hasMore: false, nextCursor: null, limit: 10 },
            },
          },
        },
        {
          slug: 'createDatabaseItem',
          input: { databaseId: 'database1', fields: { Name: 'Task' } },
          expect: { result: page },
        },
        {
          slug: 'updateDatabaseItem',
          input: { databaseId: 'database1', itemId: 'page1', fields: { Name: 'Task' } },
          expect: { result: page },
        },
        {
          slug: 'findDatabaseItem',
          input: { databaseId: 'database1', fields: {} },
          expect: { result: { success: true, results: [page] } },
        },
        {
          slug: 'listDatabasePages',
          input: { databaseId: 'database1' },
          expect: {
            result: {
              success: true,
              data: [page],
              pagination: { count: 1, hasMore: false, nextCursor: null, limit: 10 },
            },
          },
        },
        { slug: 'createPage', input: { pageId: 'page1' }, expect: { result: page } },
        {
          slug: 'appendToPage',
          input: { pageId: 'page1', content: 'Text' },
          expect: {
            result: {
              object: 'list',
              results: [{ object: 'block', id: 'block1' }],
              has_more: false,
              next_cursor: null,
            },
          },
        },
        {
          slug: 'getBlockContent',
          input: { parentId: 'page1' },
          expect: { result: [{ object: 'block', id: 'block1' }] },
        },
        {
          slug: 'archiveDatabaseItem',
          input: { databaseId: 'database1', itemId: 'page1' },
          expect: { result: page },
        },
        {
          slug: 'restoreDatabaseItem',
          input: { databaseId: 'database1', itemId: 'page1' },
          expect: { result: page },
        },
        {
          slug: 'addComment',
          input: { pageId: 'page1', commentText: 'Hi' },
          expect: { result: comment },
        },
        {
          slug: 'retrieveDatabase',
          input: { databaseId: 'database1' },
          expect: {
            result: dataSource,
          },
        },
        { slug: 'getPageComments', input: { pageId: 'page1' }, expect: { result: [comment] } },
        {
          slug: 'listPages',
          input: {},
          expect: {
            result: {
              success: true,
              data: [
                {
                  id: 'page1',
                  title: 'Task Alpha',
                  url: 'https://www.notion.so/Task-Alpha-page1',
                  lastEditedTime: '2026-09-13T11:00:00.000Z',
                },
              ],
              pagination: { count: 1, hasMore: false, nextCursor: null, limit: 25 },
            },
          },
        },
        { slug: 'getPageMarkdown', input: { pageId: 'page1' }, expect: { result: markdown } },
        {
          slug: 'customApiCall',
          input: { method: 'GET', path: '/custom' },
          expect: {
            result: {
              status: 200,
              headers: { 'content-type': 'application/json' },
              body: { ok: true },
            },
          },
        },
      ],
      triggers: triggers.map(({ slug }) => ({ slug, type: 'polling' })),
      oauth: true,
    });

    expect(transport).toHaveBeenCalled();
  });

  it('sets authentication and version headers and rejects unsafe paths and malformed responses', async () => {
    const { requests } = installTransport();
    const { piece, req } = request();

    await piece.customApiCall({ input: { method: 'GET', path: '/custom' }, req });

    expect(requests[0]?.url.href).toBe('https://api.notion.com/v1/custom');
    expect(Object.fromEntries(new Headers(requests[0]?.init.headers))).toMatchObject({
      authorization: 'Bearer secret_test',
      'notion-version': '2026-12-01',
    });
    await expect(
      piece.customApiCall({ input: { method: 'GET', path: '/users/../custom' }, req }),
    ).rejects.toThrow('custom API path must be relative to the Notion API');
    await expect(
      piece.customApiCall({
        input: { method: 'GET', path: '/custom', headers: { Authorization: 'Bearer stolen' } },
        req,
      }),
    ).rejects.toThrow("cannot set the 'Authorization' header");
    expect(requests).toHaveLength(1);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ id: 'missing-object' })));

    await expect(piece.createPage({ input: { pageId: 'page1' }, req })).rejects.toThrow();
  });

  it('executes every polling transport and advances timestamp cursors', async () => {
    installTransport();
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-13T12:00:00.000Z'));

    const { piece, req } = request();
    const definition = pieceFactoryDefinition(createNotion);
    const client = await piece.client({ req });
    const context = {
      cursor: Date.parse('2026-09-13T09:00:00.000Z'),
      client,
      options: {},
      req,
    };

    const runs = [
      () => newDatabaseItem.run({ ...context, input: { databaseId: 'database1' } }),
      () => updatedDatabaseItem.run({ ...context, input: { databaseId: 'database1' } }),
      () => newComment.run({ ...context, input: { pageId: 'page1' } }),
      () => updatedPage.run({ ...context, input: {} }),
    ];

    expect(definition.triggers).toEqual([
      newDatabaseItem,
      updatedDatabaseItem,
      newComment,
      updatedPage,
    ]);

    for (const run of runs) {
      const result = await run();

      expect(result.events).toHaveLength(1);
      expect(result.cursor).toBe(Date.parse('2026-09-13T12:00:00.000Z'));
    }
  });

  it('records a baseline cursor for every polling trigger without calling Notion', async () => {
    const { requests } = installTransport();
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-13T12:00:00.000Z'));

    const { piece, req } = request();
    const client = await piece.client({ req });
    const context = { client, options: {}, req };
    const before = requests.length;
    const runs = [
      () => newDatabaseItem.run({ ...context, input: { databaseId: 'database1' } }),
      () => updatedDatabaseItem.run({ ...context, input: { databaseId: 'database1' } }),
      () => newComment.run({ ...context, input: { pageId: 'page1' } }),
      () => updatedPage.run({ ...context, input: {} }),
    ];

    for (const run of runs) {
      await expect(run()).resolves.toEqual({
        events: [],
        cursor: Date.parse('2026-09-13T12:00:00.000Z'),
      });
    }

    expect(requests).toHaveLength(before);
  });

  it('maps exact and contains database filters and omits empty fields', async () => {
    const { requests } = installTransport();
    const { piece, req } = request();

    await piece.findDatabaseItem({
      input: { databaseId: 'database1', fields: { Name: 'Task', Missing: '', Unknown: 'no' } },
      req,
    });

    await piece.listDatabasePages({
      input: { databaseId: 'database1', fields: { Name: 'Task', Missing: null } },
      req,
    });

    const queries = requests.filter(({ url }) => url.pathname.endsWith('/query'));

    expect(JSON.parse(String(queries[0]?.init.body))).toMatchObject({
      filter: { and: [{ property: 'Name', title: { equals: 'Task' } }] },
    });
    expect(JSON.parse(String(queries[1]?.init.body))).toMatchObject({
      filter: { and: [{ property: 'Name', title: { contains: 'Task' } }] },
    });
  });

  it('recurses through paginated block children only to the requested depth', async () => {
    const transport = vi.fn((input: string | URL | Request) =>
      Promise.resolve(blockChildrenResponse(new URL(String(input)))),
    );

    vi.stubGlobal('fetch', transport);

    const { piece, req } = request();
    const result = await piece.getBlockContent({ input: { parentId: 'root', depth: 2 }, req });

    expect(result).toEqual([
      {
        object: 'block',
        id: 'parent',
        has_children: true,
        children: [{ object: 'block', id: 'child', has_children: true }],
      },
      { object: 'block', id: 'leaf', has_children: false },
    ]);
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('pages through a poll and takes the minutes from the cursor to the current one', async () => {
    const boundary = '2026-09-13T09:00:00.000Z';
    const newer = { ...page, id: 'newer', created_time: '2026-09-13T10:00:00.000Z' };
    const atBoundary = { ...page, id: 'boundary', created_time: boundary };
    const current = { ...page, id: 'current', created_time: '2026-09-13T12:00:00.000Z' };
    const transport = vi.fn((input: string | URL | Request, init: RequestInit = {}) => {
      if (init.method !== 'POST') return Promise.resolve(response(dataSource));

      expect(new URL(String(input)).pathname).toBe('/v1/data_sources/source1/query');

      const body = JSON.parse(String(init.body));

      return Promise.resolve(
        body.start_cursor
          ? response({ object: 'list', results: [newer], has_more: false, next_cursor: null })
          : response({
              object: 'list',
              results: [current, atBoundary],
              has_more: true,
              next_cursor: 'next',
            }),
      );
    });

    vi.stubGlobal('fetch', transport);
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-13T12:00:10.000Z'));

    const { piece, req } = request();

    expect(pieceFactoryDefinition(createNotion).triggers?.[0]).toBe(newDatabaseItem);

    const result = await newDatabaseItem.run({
      input: { databaseId: 'source1' },
      cursor: Date.parse(boundary),
      client: await piece.client({ req }),
      options: {},
      req,
    });

    expect(result.events).toEqual([atBoundary, newer]);
    expect(result.cursor).toBe(Date.parse('2026-09-13T12:00:00.000Z'));
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('reports a page created later in the minute of a poll once, on the next poll', async () => {
    const created = { ...page, id: 'new', created_time: '2026-09-13T12:05:00.000Z' };
    const now = vi.spyOn(Date, 'now');

    vi.stubGlobal(
      'fetch',
      vi.fn((_input: string | URL | Request, init: RequestInit = {}) => {
        if (init.method !== 'POST') return Promise.resolve(response(dataSource));

        const results = Date.now() < Date.parse('2026-09-13T12:05:30.000Z') ? [] : [created];

        return Promise.resolve(
          response({ object: 'list', results, has_more: false, next_cursor: null }),
        );
      }),
    );

    const { piece, req } = request();
    const client = await piece.client({ req });
    const events: unknown[][] = [];
    let cursor: unknown = Date.parse('2026-09-13T12:00:10.000Z');

    for (const time of ['12:05:10', '12:10:10', '12:15:10']) {
      now.mockReturnValue(Date.parse(`2026-09-13T${time}.000Z`));

      const result = await newDatabaseItem.run({
        input: { databaseId: 'source1' },
        cursor: cursor as number,
        client,
        options: {},
        req,
      });

      events.push(result.events);
      cursor = result.cursor;
    }

    expect(events).toEqual([[], [created], []]);
  });

  it('reports a page that something edits just before every poll', async () => {
    const now = vi.spyOn(Date, 'now');

    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        const minute = Math.floor(Date.now() / 60_000) * 60_000;
        const edited = { ...page, last_edited_time: new Date(minute).toISOString() };

        return Promise.resolve(
          response({ object: 'list', results: [edited], has_more: false, next_cursor: null }),
        );
      }),
    );

    const { piece, req } = request();
    const client = await piece.client({ req });
    const events: unknown[] = [];
    let cursor: unknown = Date.parse('2026-09-13T12:00:00.000Z');

    for (const time of ['12:05:02', '12:10:02']) {
      now.mockReturnValue(Date.parse(`2026-09-13T${time}.000Z`));

      const result = await updatedPage.run({
        input: {},
        cursor: cursor as number,
        client,
        options: {},
        req,
      });

      events.push(...result.events.map((event) => event.last_edited_time));
      cursor = result.cursor;
    }

    expect(events).toEqual(['2026-09-13T12:05:00.000Z', '2026-09-13T12:10:00.000Z']);
  });

  it('resolves a database ID to its data source and queries it with every property', async () => {
    const { requests } = installTransport();
    const { piece, req } = request();

    await piece.listDatabasePages({ input: { databaseId: 'database1' }, req });

    await piece.createDatabaseItem({
      input: { databaseId: 'database1', fields: { Name: 'T' } },
      req,
    });

    await piece.archiveDatabaseItem({ input: { databaseId: 'database1', itemId: 'page1' }, req });
    await piece.listDatabases({ input: {}, req });

    const query = requests.find(({ url }) => url.pathname.endsWith('/query'));
    const create = requests.find(({ url }) => url.pathname === '/v1/pages');
    const archive = requests.find(({ init }) => init.method === 'PATCH');
    const search = requests.find(({ url }) => url.pathname === '/v1/search');

    expect(requests.slice(0, 3).map(({ url }) => url.pathname)).toEqual([
      '/v1/data_sources/database1',
      '/v1/databases/database1',
      '/v1/data_sources/source1',
    ]);
    expect(query?.url.pathname).toBe('/v1/data_sources/source1/query');
    expect(query?.url.searchParams.getAll('filter_properties')).toEqual(['title', 'a;b']);
    expect(JSON.parse(String(create?.init.body))).toMatchObject({
      parent: { type: 'data_source_id', data_source_id: 'source1' },
      properties: { Name: { title: [{ text: { content: 'T' } }] } },
    });
    expect(JSON.parse(String(archive?.init.body))).toEqual({ in_trash: true });
    expect(JSON.parse(String(search?.init.body))).toMatchObject({
      filter: { property: 'object', value: 'data_source' },
    });
  });

  it('names the data sources of a database that has several', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL | Request) =>
        Promise.resolve(
          new URL(String(input)).pathname.startsWith('/v1/databases/')
            ? response({
                object: 'database',
                id: 'database1',
                data_sources: [
                  { id: 'a', name: 'Tasks' },
                  { id: 'b', name: 'Archive' },
                ],
              })
            : response({ object: 'error', code: 'object_not_found', message: 'missing' }, 404),
        ),
      ),
    );

    const { piece, req } = request();

    await expect(
      piece.retrieveDatabase({ input: { databaseId: 'database1' }, req }),
    ).rejects.toThrow('pass one of their IDs instead: a (Tasks), b (Archive)');
  });

  it('does not treat a failed data source request other than not found as a database ID', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(response({ object: 'error', code: 'unauthorized', message: 'no' }, 401)),
    );

    const { piece, req } = request();

    await expect(
      piece.retrieveDatabase({ input: { databaseId: 'database1' }, req }),
    ).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
  });

  it('reads a page as v2 markdown by ID or URL and passes truncated through', async () => {
    const transport = vi.fn((_input: string | URL | Request) =>
      Promise.resolve(response({ ...markdown, truncated: true, unknown_block_ids: ['b1'] })),
    );

    vi.stubGlobal('fetch', transport);

    const { piece, req } = request();
    const child = 'https://www.notion.so/Child-0123456789abcdef0123456789abcdef?pvs=4';

    await expect(piece.getPageMarkdown({ input: { pageId: child }, req })).resolves.toMatchObject({
      markdown: markdown.markdown,
      truncated: true,
      unknown_block_ids: ['b1'],
    });

    const url = new URL(String(transport.mock.calls[0]?.[0]));

    expect(url.pathname).toBe('/v1/pages/0123456789abcdef0123456789abcdef/markdown');
    expect(url.searchParams.get('markdown_version')).toBe('v2');
    await expect(
      piece.getPageMarkdown({ input: { pageId: 'https://www.notion.so/no-id' }, req }),
    ).rejects.toThrow('No Notion page ID');
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('lists shared pages without a title query and pages through the cursor', async () => {
    const { requests } = installTransport();
    const { piece, req } = request();

    await piece.listPages({ input: {}, req });
    await piece.listPages({ input: { query: 'SOP', limit: 5, cursor: 'next' }, req });

    const [all, matching] = requests.map(({ init }) => JSON.parse(String(init.body)));

    expect(all).toEqual({
      filter: { property: 'object', value: 'page' },
      sort: { direction: 'descending', timestamp: 'last_edited_time' },
      page_size: 25,
    });
    expect(matching).toMatchObject({ query: 'SOP', page_size: 5, start_cursor: 'next' });
  });

  it('names the title query of a page search in its summary', () => {
    const { piece } = request();
    const summarize = pieceActionDefinition(piece.listPages)?.summary as (args: {
      calls: { input: { query?: string } }[];
    }) => string;

    expect(summarize({ calls: [{ input: { query: 'SOP' } }] })).toBe('searched Notion for “SOP”');
    expect(summarize({ calls: [{ input: {} }] })).toBe('listed Notion pages');
  });
});
