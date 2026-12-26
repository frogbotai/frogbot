import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useBoardRecords } from '../../../../../packages/ui/src/admin/views/Board/useBoardRecords';
import { VIEW_RETRY_DELAY } from '../../../../../packages/ui/src/admin/views/records/useViewRecords';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { live: true } }, useAsTitle: 'title' },
      slug: 'tasks',
    }),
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
        near: () => columns.map(({ key }) => key),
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

describe('useBoardRecords with live changes', () => {
  type LiveRow = Row & { updatedAt: string };

  class FakeEventSource {
    static all: FakeEventSource[] = [];
    listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

    constructor(public url: string) {
      FakeEventSource.all.push(this);
    }

    addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }

    close() {}

    emit(type: string, data = '') {
      this.listeners.get(type)?.forEach((listener) => listener({ data } as MessageEvent<string>));
    }
  }

  const liveColumns = [
    { key: 'string:backlog', label: 'Backlog', value: 'backlog' },
    { key: 'string:done', label: 'Done', value: 'done' },
  ];

  const renderBoard = () =>
    renderHook(
      (props: { filter?: Record<string, unknown> }) =>
        useBoardRecords({
          collectionSlug: 'tasks',
          columns: liveColumns,
          filter: props.filter,
          groupBy: 'status',
          limit: 10,
          near: () => liveColumns.map(({ key }) => key),
        }),
      { initialProps: {} },
    );

  let server: LiveRow[];
  let requests: { column?: string; ids?: string[]; limit: number; page: number }[];

  const card = (id: string, status: string, minute = 1): LiveRow => ({
    id,
    status,
    title: `Card ${id}`,
    updatedAt: `2026-12-14T00:0${minute}:00.000Z`,
  });

  const push = (id: string, updatedAt: string, operation = 'update') =>
    act(() =>
      FakeEventSource.all[0]?.emit(
        'changes',
        JSON.stringify([{ collection: 'tasks', id, operation, updatedAt }]),
      ),
    );

  beforeEach(() => {
    FakeEventSource.all = [];
    requests = [];
    vi.stubGlobal('EventSource', FakeEventSource);

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const params = new URLSearchParams(String(init.body));
        const limit = Number(params.get('limit'));
        const page = Number(params.get('page') ?? 1);
        const ids = [...params].find(([key]) => key.endsWith('[id][in]'))?.[1].split(',');

        if (ids) {
          requests.push({ ids, limit, page });

          return json(server.filter((row) => ids.includes(row.id)));
        }

        const column = columnOf(String(init.body));
        const docs = server.filter((row) => (row.status ?? '') === column);

        requests.push({ column, limit, page });

        return Promise.resolve(
          new Response(
            JSON.stringify({
              docs: docs.slice((page - 1) * limit, page * limit),
              hasNextPage: docs.length > page * limit,
            }),
            { status: 200 },
          ),
        );
      }),
    );
  });

  it('moves a card another person moved, refetching only its two columns', async () => {
    server = [card('x', 'backlog'), card('y', 'done')];

    const { result } = renderBoard();

    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => FakeEventSource.all[0]?.emit('open'));
    requests = [];
    server = [{ ...card('x', 'done', 2) }, card('y', 'done')];

    push('x', server[0].updatedAt);

    await waitFor(() =>
      expect(result.current.rows.find((row) => row.id === 'x')?.status).toBe('done'),
    );

    expect(requests[0]?.ids).toEqual(['x']);
    expect(requests.slice(1).map(({ column }) => column)).toEqual(
      expect.arrayContaining(['backlog', 'done']),
    );
    expect(requests).toHaveLength(3);
    expect(result.current.rows.filter((row) => row.id === 'x')).toHaveLength(1);
  });

  it('keeps a column at page 3 when a change refetches it', async () => {
    server = Array.from({ length: 35 }, (_, index) => card(`c${index}`, 'backlog'));

    const { result } = renderBoard();

    await waitFor(() => expect(result.current.status).toBe('ready'));

    await act(async () => {
      await result.current.fetchColumn('string:backlog', 2);
      await result.current.fetchColumn('string:backlog', 3);
    });

    expect(result.current.rows).toHaveLength(30);

    requests = [];
    server[4] = { ...server[4], title: 'Renamed', updatedAt: '2026-12-14T00:02:00.000Z' };
    push('c4', server[4].updatedAt);

    await waitFor(() =>
      expect(result.current.rows.find((row) => row.id === 'c4')?.title).toBe('Renamed'),
    );

    expect(requests.find(({ column }) => column === 'backlog')).toMatchObject({
      limit: 30,
      page: 1,
    });
    expect(result.current.rows).toHaveLength(30);
    expect(result.current.data?.columns['string:backlog']).toEqual({ hasMore: true, page: 3 });
  });

  it("makes no request for the echo of this tab's own save", async () => {
    server = [card('x', 'backlog'), card('y', 'done', 2)];

    const { result } = renderBoard();

    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setRows((rows) => [card('x', 'backlog', 2), ...rows.slice(1)]));
    requests = [];

    push('x', card('x', 'backlog', 2).updatedAt);
    push('y', card('y', 'done', 3).updatedAt);

    await waitFor(() => expect(requests[0]?.ids).toEqual(['y']));
  });

  it('removes a card deleted elsewhere', async () => {
    server = [card('x', 'backlog'), card('y', 'backlog')];

    const { result } = renderBoard();

    await waitFor(() => expect(result.current.status).toBe('ready'));
    server = [card('y', 'backlog')];
    push('x', '2026-12-14T00:02:00.000Z', 'delete');

    await waitFor(() => expect(result.current.rows.map(({ id }) => id)).toEqual(['y']));
  });

  it('lets a new query finish while changes keep arriving', async () => {
    server = [card('x', 'backlog')];

    const { rerender, result } = renderBoard();

    await waitFor(() => expect(result.current.status).toBe('ready'));

    const columnFetch = vi.mocked(fetch).getMockImplementation();
    let aborted = 0;

    vi.mocked(fetch).mockImplementation((url, init) => {
      if (String(init?.body).includes('%5Bid%5D%5Bin%5D')) return columnFetch!(url, init);

      return new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => {
          aborted += 1;
          reject(new DOMException('aborted', 'AbortError'));
        }),
      );
    });

    rerender({ filter: { title: { like: 'Card' } } });
    requests = [];
    push('x', card('x', 'backlog', 2).updatedAt);

    await waitFor(() => expect(requests.some(({ ids }) => ids)).toBe(true));

    await act(async () => {
      await Promise.resolve();
    });

    expect(aborted).toBe(0);
    expect(result.current.status).toBe('refreshing');
  });

  it('catches up on a change skipped while a new query loaded', async () => {
    server = [card('x', 'backlog')];

    const { rerender, result } = renderBoard();

    await waitFor(() => expect(result.current.status).toBe('ready'));

    const base = vi.mocked(fetch).getMockImplementation();
    const held: (() => void)[] = [];

    vi.mocked(fetch).mockImplementation((url, init) => {
      const answer = base!(url, init);

      if (String(init?.body).includes('%5Bid%5D%5Bin%5D')) return answer;

      return new Promise<Response>((resolve) => held.push(() => void answer.then(resolve)));
    });

    rerender({ filter: { title: { like: 'Card' } } });
    await waitFor(() => expect(held.length).toBeGreaterThanOrEqual(2));
    requests = [];
    server = [card('x', 'done', 2)];
    push('x', server[0].updatedAt);
    await waitFor(() => expect(requests.some(({ ids }) => ids)).toBe(true));

    vi.mocked(fetch).mockImplementation(base!);
    act(() => held.forEach((release) => release()));

    await waitFor(() =>
      expect(result.current.rows.find((row) => row.id === 'x')?.status).toBe('done'),
    );
  });
});
