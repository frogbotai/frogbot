import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useUnscheduled } from '../../../packages/ui/src/admin/views/unscheduled/useUnscheduled.js';

let listQuery: { search?: string; where?: Record<string, unknown> } = {};

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { useAsTitle: 'title' }, slug: 'tasks' }),
  }),
  useListQuery: () => ({ query: listQuery }),
}));

vi.mock('../../../packages/ui/src/admin/views/records/viewSearch.js', () => ({
  buildViewSearchWhere: ({ search }: { search?: string }) =>
    Promise.resolve(search ? { title: { like: search } } : undefined),
}));

type Doc = { id: string; title: string };

type Query = { limit: number; page: number; where: Record<string, unknown> };

let server: Doc[] = [];
let scheduled = new Set<string>();
let queries: Query[] = [];
let gate: ((query: Query) => Promise<void> | undefined) | undefined;

const matches = (doc: Doc, where: unknown): boolean => {
  if (!where || typeof where !== 'object') return true;
  const node = where as Record<string, unknown>;
  if (Array.isArray(node.and)) return node.and.every((item) => matches(doc, item));
  if (Array.isArray(node.or)) return node.or.some((item) => matches(doc, item));
  const title = node.title as { like?: string } | undefined;
  if (title?.like) return doc.title.includes(title.like);

  return true;
};

vi.mock('../../../packages/ui/src/admin/views/records/findRecords.js', () => ({
  findRecords: async ({ query }: { query: Query }) => {
    queries.push(query);
    await gate?.(query);
    const all = server.filter((doc) => !scheduled.has(doc.id) && matches(doc, query.where));
    const docs = all.slice((query.page - 1) * query.limit, query.page * query.limit);

    return { docs, hasNextPage: query.page * query.limit < all.length, totalDocs: all.length };
  },
}));

const docs = (count: number, prefix = 'Task') =>
  Array.from({ length: count }, (_, index) => ({
    id: String(index + 1),
    title: `${prefix} ${index + 1}`,
  }));

const renderTray = (props: Partial<Parameters<typeof useUnscheduled<Doc>>[0]> = {}) =>
  renderHook(
    (extra: Partial<Parameters<typeof useUnscheduled<Doc>>[0]>) =>
      useUnscheduled<Doc>({
        collectionSlug: 'tasks',
        enabled: true,
        end: 'dueDate',
        normalize: (doc) => doc as Doc,
        start: 'startDate',
        ...props,
        ...extra,
      }),
    { initialProps: {} },
  );

beforeEach(() => {
  server = [];
  scheduled = new Set();
  queries = [];
  gate = undefined;
  listQuery = {};
});

afterEach(() => vi.restoreAllMocks());

describe('useUnscheduled', () => {
  it('after a row is scheduled, loading more neither skips nor repeats a record', async () => {
    server = docs(30);
    const { result } = renderTray();

    await waitFor(() => expect(result.current.rows).toHaveLength(25));

    act(() => {
      scheduled.add('1');
      result.current.remove('1');
    });

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.loading).toBe(false));

    const ids = result.current.rows.map((row) => row.id).sort((a, b) => Number(a) - Number(b));

    expect(ids).toEqual(
      docs(30)
        .slice(1)
        .map((doc) => doc.id),
    );
  });

  it('a load-more still in flight when the search changes does not add rows of the old query', async () => {
    server = [...docs(30, 'Task'), { id: 'x1', title: 'Hiring plan' }];
    const { rerender, result } = renderTray();

    await waitFor(() => expect(result.current.rows).toHaveLength(25));

    let release: () => void = () => undefined;

    gate = (query) =>
      query.page === 2 ? new Promise<void>((resolve) => (release = resolve)) : undefined;

    act(() => result.current.loadMore());

    listQuery = { search: 'Hiring' };
    rerender({});
    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(['x1']));

    await act(async () => {
      release();
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.rows.map((row) => row.title)).toEqual(['Hiring plan']);
    expect(result.current.count).toBe(1);
  });

  it('ANDs the view filter, the current filters, the search and the undated clause', async () => {
    listQuery = { search: 'Plan', where: { status: { equals: 'open' } } };
    const filter = { archived: { equals: false } };
    renderTray({ filter });

    await waitFor(() => expect(queries).toHaveLength(1));

    expect(queries[0].where).toEqual({
      and: [
        filter,
        { status: { equals: 'open' } },
        { title: { like: 'Plan' } },
        {
          and: [
            { or: [{ startDate: { exists: false } }, { startDate: { equals: null } }] },
            { or: [{ dueDate: { exists: false } }, { dueDate: { equals: null } }] },
          ],
        },
      ],
    });
    expect(queries[0].limit).toBe(25);
  });

  it('off, it asks the server nothing and counts zero', async () => {
    server = docs(3);
    const { result } = renderTray({ enabled: false });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(queries).toHaveLength(0);
    expect(result.current.count).toBe(0);
  });

  it('counts every match, not just the first page', async () => {
    server = docs(140);
    const { result } = renderTray();

    await waitFor(() => expect(result.current.count).toBe(140));
  });
});
