import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useBoardRecords } from '../../../../../packages/ui/src/admin/views/Board/useBoardRecords';
import { VIEW_RETRY_DELAY } from '../../../../../packages/ui/src/admin/views/records/useViewRecords';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { useAsTitle: 'title' }, slug: 'tasks' }),
  }),
  useListQuery: () => ({ query: {} }),
}));

type Row = { id: string; status?: string; title: string };

const columns = [
  { key: 'backlog', label: 'Backlog', value: 'backlog' },
  { key: 'done', label: 'Done', value: 'done' },
];

let calls: string[] = [];
let responder: (column: string) => Promise<Response>;

const json = (docs: Row[]) =>
  Promise.resolve(new Response(JSON.stringify({ docs, hasNextPage: false }), { status: 200 }));

const failure = (status: number) =>
  Promise.resolve(new Response(JSON.stringify({ errors: [{ message: 'down' }] }), { status }));

function columnOf(body: string): string {
  const params = new URLSearchParams(body);

  for (const [key, value] of params) {
    if (key.endsWith('[status][equals]')) return value;
  }

  return '';
}

const renderBoard = (filter?: Record<string, unknown>) =>
  renderHook(
    (props: { filter?: Record<string, unknown> }) =>
      useBoardRecords({
        collectionSlug: 'tasks',
        columns,
        filter: props.filter,
        groupBy: 'status',
        limit: 10,
      }),
    { initialProps: { filter } },
  );

describe('useBoardRecords', () => {
  beforeEach(() => {
    calls = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const column = columnOf(String(init.body));

        calls.push(column);

        return responder(column);
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('marks every column pending before the skeleton shows, so none says "No cards"', () => {
    responder = () => new Promise<Response>(() => undefined);

    const { result } = renderBoard();

    expect(result.current.columnStatus(false)).toEqual({
      '': 'pending',
      backlog: 'pending',
      done: 'pending',
    });
    expect(result.current.columnStatus(true).done).toBe('loading');
  });

  it("keeps a moved card in its new column when a refetch answered before the move's PATCH", async () => {
    let server: Row = { id: 'x', status: 'backlog', title: 'Card X' };
    const held: (() => void)[] = [];
    let hold = false;
    const answer = (column: string) => json(server.status === column ? [{ ...server }] : []);

    responder = (column) => {
      if (!hold) return answer(column);

      const reply = answer(column);

      return new Promise<Response>((resolve) => held.push(() => void reply.then(resolve)));
    };

    const { rerender, result } = renderBoard();

    await waitFor(() => expect(result.current.status).toBe('ready'));
    hold = true;
    rerender({ filter: { title: { exists: true } } });
    await waitFor(() => expect(held).toHaveLength(3));

    const fetchColumnAtMove = result.current.fetchColumn;

    server = { ...server, status: 'done' };
    hold = false;

    await act(async () => {
      await Promise.all([fetchColumnAtMove('backlog', 1), fetchColumnAtMove('done', 1)]);
    });

    act(() => held.forEach((release) => release()));

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.rows.find((row) => row.id === 'x')?.status).toBe('done');
  });

  it('retries a single column that failed with 503 once after the retry delay', async () => {
    vi.useFakeTimers();

    let doneFails = true;

    responder = (column) =>
      column === 'done' && doneFails
        ? failure(503)
        : json(column === 'done' ? [{ id: 'd1', status: 'done', title: 'Shipped' }] : []);

    const { result } = renderBoard();

    await act(() => vi.advanceTimersByTimeAsync(10));

    expect(result.current.columnStatus(false).done).toBe('error');

    doneFails = false;
    await act(() => vi.advanceTimersByTimeAsync(VIEW_RETRY_DELAY + 100));

    expect(calls.filter((column) => column === 'done')).toHaveLength(2);
    expect(result.current.rows.map((row) => row.title)).toEqual(['Shipped']);
  });

  it('retries a failed column when the browser comes back online', async () => {
    let doneFails = true;

    responder = (column) =>
      column === 'done' && doneFails
        ? Promise.reject(new TypeError('Failed to fetch'))
        : json(column === 'done' ? [{ id: 'd1', status: 'done', title: 'Shipped' }] : []);

    const { result } = renderBoard();

    await waitFor(() => expect(result.current.columnStatus(false).done).toBe('error'));
    doneFails = false;

    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(result.current.rows.map((row) => row.title)).toEqual(['Shipped']));
  });

  it('is not empty when a column failed and the loaded ones have no cards', async () => {
    responder = (column) => (column === 'done' ? failure(500) : json([]));

    const { result } = renderBoard();

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.columnStatus(false).done).toBe('error');
    expect(result.current.isEmpty).toBe(false);
  });
});
