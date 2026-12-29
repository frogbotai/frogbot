import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BOARD_NEAR_DELAY,
  findNearColumns,
  useNearColumns,
} from '../../../../../packages/ui/src/admin/views/Board/nearColumns';
import { useBoardRecords } from '../../../../../packages/ui/src/admin/views/Board/useBoardRecords';

const state = vi.hoisted(() => ({ query: {} as { sort?: string } }));

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { live: true } }, useAsTitle: 'title' },
      slug: 'tasks',
    }),
  }),
  useListQuery: () => ({ query: state.query }),
}));

type Row = { id: string; person?: string; title: string; updatedAt?: string };

type Request = {
  column: string;
  ids?: string;
  limit: number;
  page: number;
  reply: (response?: Response) => void;
};

class FakeEventSource {
  static last: FakeEventSource | undefined;
  listeners = new Map<string, (event: MessageEvent<string>) => void>();

  constructor() {
    FakeEventSource.last = this;
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, listener);
  }

  close() {}
}

const PEOPLE = 200;
const SCREEN = 5;
const person = (index: number) => `string:p${index}`;
const columns = Array.from({ length: PEOPLE }, (_, index) => ({
  key: person(index),
  label: `Person ${index}`,
  value: `p${index}`,
}));

let server: Row[];
let requests: Request[];
let held: boolean;
let near: string[] | undefined;

const columnsAsked = () => requests.map(({ column }) => column);
const failure = () =>
  new Response(JSON.stringify({ errors: [{ message: 'down' }] }), { status: 500 });

const renderBoard = (onLiveChange?: () => void) =>
  renderHook(
    ({ filter }: { filter?: Record<string, unknown> }) =>
      useBoardRecords({
        collectionSlug: 'tasks',
        columns,
        filter,
        groupBy: 'person',
        limit: 10,
        near: () => near,
        onLiveChange,
      }),
    { initialProps: {} },
  );

const answer = (column: string, response?: Response) =>
  act(async () => {
    requests.filter((request) => request.column === column).forEach(({ reply }) => reply(response));
    await Promise.resolve();
  });

const tell = (change: { id: string; operation: string }) =>
  FakeEventSource.last?.listeners.get('changes')?.({
    data: JSON.stringify([
      { collection: 'tasks', updatedAt: '2026-12-14T09:00:00.000Z', ...change },
    ]),
  } as MessageEvent<string>);

beforeEach(() => {
  server = columns.flatMap(({ value }) => [
    { id: `${value}-a`, person: value, title: `${value} a` },
    { id: `${value}-b`, person: value, title: `${value} b` },
  ]);

  requests = [];
  held = false;
  near = columns.slice(0, SCREEN).map(({ key }) => key);
  state.query = {};
  FakeEventSource.last = undefined;
  vi.stubGlobal('EventSource', FakeEventSource);

  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init: RequestInit) => {
      const params = [...new URLSearchParams(String(init.body))];
      const read = (suffix: string) => params.find(([key]) => key.endsWith(suffix))?.[1];
      const [column, ids] = [read('[person][equals]') ?? '', read('[id][in]')];
      const [limit, page] = [Number(read('limit')), Number(read('page') ?? 1)];
      const docs = server.filter((row) =>
        ids ? ids.split(',').includes(row.id) : (row.person ?? '') === column,
      );

      return new Promise<Response>((resolve, reject) => {
        const reply = (
          response = new Response(
            JSON.stringify({
              docs: docs.slice((page - 1) * limit, page * limit),
              hasNextPage: docs.length > page * limit,
            }),
          ),
        ) => resolve(response);

        requests.push({ column, ids, limit, page, reply });

        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );

        if (!held) reply();
      });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('board columns load as they come near', () => {
  it('drops a card deleted elsewhere while its column was still loading', async () => {
    const onLiveChange = vi.fn();
    const { result } = renderBoard(onLiveChange);

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));

    held = true;
    requests = [];
    near = [person(7)];
    act(() => result.current.openColumns());

    server = server.filter(({ id }) => id !== 'p7-a');
    act(() => tell({ id: 'p7-a', operation: 'delete' }));
    await waitFor(() => expect(onLiveChange).toHaveBeenCalled());

    held = false;
    await answer('p7');

    await waitFor(() =>
      expect(result.current.rows.filter((row) => row.person === 'p7')).toEqual([
        { id: 'p7-b', person: 'p7', title: 'p7 b' },
      ]),
    );
  });

  it('counts again when a card in a column that has not loaded leaves the filter', async () => {
    const onLiveChange = vi.fn();
    const { result } = renderBoard(onLiveChange);

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));

    server = server.filter(({ id }) => id !== 'p150-a');
    act(() => tell({ id: 'p150-a', operation: 'update' }));

    await waitFor(() => expect(onLiveChange).toHaveBeenCalledTimes(1));

    expect(columnsAsked()).not.toContain('p150');
  });

  it('asks only for the columns near the screen, then for new ones once', async () => {
    const { result } = renderBoard();

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));

    expect(columnsAsked().sort()).toEqual(['', 'p0', 'p1', 'p2', 'p3', 'p4']);
    expect(result.current.columnStatus(false)[person(4)]).toBeUndefined();
    expect(result.current.columnStatus(true)[person(5)]).toBe('pending');

    requests = [];
    near = [person(3), person(4), person(5), person(6)];

    act(() => {
      result.current.openColumns();
      result.current.openColumns();
    });

    expect(result.current.columnStatus(false)[person(5)]).toBe('loading');

    await waitFor(() => expect(result.current.rows).toHaveLength((SCREEN + 2) * 2));
    act(() => result.current.openColumns());

    expect(columnsAsked()).toEqual(['p5', 'p6']);
  });

  it('shows the first column that answers while the others still load', async () => {
    held = true;

    const { result } = renderBoard();

    await waitFor(() => expect(requests).toHaveLength(SCREEN + 1));
    await answer('');

    expect(result.current.status).toBe('loading');

    await answer('p2');

    expect(result.current.status).toBe('ready');
    expect(result.current.rows.map(({ id }) => id)).toEqual(['p2-a', 'p2-b']);
    expect(result.current.columnStatus(false)).toMatchObject({
      [person(0)]: 'loading',
      [person(9)]: 'pending',
    });
    expect(result.current.columnStatus(false)[person(2)]).toBeUndefined();

    await answer('p0');

    expect(result.current.rows.map(({ id }) => id).sort()).toEqual([
      'p0-a',
      'p0-b',
      'p2-a',
      'p2-b',
    ]);
    expect(requests).toHaveLength(SCREEN + 1);
  });

  it('swaps every near column in one step when the query changes', async () => {
    const { rerender, result } = renderBoard();

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));
    requests = [];
    held = true;
    server = server.map((row) => ({ ...row, title: `new ${row.title}` }));
    rerender({ filter: { title: { exists: true } } });
    await waitFor(() => expect(requests).toHaveLength(SCREEN + 1));
    await answer('p0');

    expect(result.current.status).toBe('refreshing');
    expect(result.current.rows.some(({ title }) => String(title).startsWith('new'))).toBe(false);

    for (const column of ['', 'p1', 'p2', 'p3', 'p4']) await answer(column);

    expect(result.current.status).toBe('ready');
    expect(result.current.rows).toHaveLength(SCREEN * 2);
    expect(result.current.rows.every(({ title }) => String(title).startsWith('new'))).toBe(true);
  });

  it('keeps a failed column to itself, and fails the board only when every near column does', async () => {
    held = true;

    const { result } = renderBoard();

    await waitFor(() => expect(requests).toHaveLength(SCREEN + 1));
    await answer('p1', failure());

    expect(result.current.status).toBe('loading');

    for (const column of ['', 'p0', 'p2', 'p3', 'p4']) await answer(column);

    expect(result.current.status).toBe('ready');
    expect(result.current.columnStatus(false)[person(1)]).toBe('error');
    expect(result.current.rows).toHaveLength((SCREEN - 1) * 2);

    cleanup();
    requests = [];

    const { result: down } = renderBoard();

    await waitFor(() => expect(requests).toHaveLength(SCREEN + 1));

    for (const { column } of [...requests]) await answer(column, failure());

    expect(down.current.status).toBe('error');
  });

  it('asks for a failed column again when it comes back near, not while it is far or stays there', async () => {
    held = true;

    const { result } = renderBoard();
    const settle = () => act(() => result.current.openColumns());
    const shown = near;

    await waitFor(() => expect(requests).toHaveLength(SCREEN + 1));

    for (const column of ['', 'p0', 'p2', 'p3', 'p4']) await answer(column);

    await answer('p1', failure());

    expect(result.current.columnStatus(false)[person(1)]).toBe('error');

    requests = [];
    settle();

    expect(columnsAsked()).toEqual([]);

    near = [person(100)];
    settle();
    act(() => void window.dispatchEvent(new Event('online')));

    expect(columnsAsked()).toEqual(['p100']);

    near = shown;
    settle();
    settle();

    expect(columnsAsked()).toEqual(['p100', 'p1']);

    await answer('p1');

    expect(result.current.columnStatus(false)[person(1)]).toBeUndefined();
  });

  it('loads the columns last near the screen while no board is drawn', async () => {
    const { rerender, result } = renderBoard();

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));
    requests = [];
    near = undefined;
    rerender({ filter: { title: { exists: true } } });

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(columnsAsked()).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', '']);
  });

  it('opens no column before a board is drawn, and never calls that empty', async () => {
    near = undefined;

    const { result } = renderBoard();

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(columnsAsked()).toEqual(['']);
    expect(result.current.isEmpty).toBe(false);

    near = [person(0)];
    act(() => result.current.openColumns());

    await waitFor(() => expect(result.current.rows).toHaveLength(2));
  });

  it('keeps a column that never loaded pending while the query changes', async () => {
    const { rerender, result } = renderBoard();

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));
    held = true;
    rerender({ filter: { title: { exists: true } } });

    await waitFor(() => expect(result.current.status).toBe('refreshing'));

    expect(result.current.columnStatus(false)).toMatchObject({
      [person(4)]: 'refreshing',
      [person(6)]: 'pending',
    });
  });
});

describe('cards placed on a column that has not loaded', () => {
  it('keeps a dropped card past page 1 when the column comes near before its refetch lands', async () => {
    server = [
      ...server,
      ...Array.from({ length: 10 }, (_, index) => ({
        id: `p7-${index}`,
        person: 'p7',
        title: `p7 ${index}`,
      })),
    ];

    const { result } = renderBoard();

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));
    requests = [];
    held = true;

    const dropped = { id: 'p0-a', person: 'p7', title: 'p0 a' };

    server = [...server.filter(({ id }) => id !== dropped.id), dropped];
    act(() => result.current.upsertRow(dropped));

    let moved: Promise<void> | undefined;

    act(() => {
      moved = result.current.refetchColumns([person(0), person(7)], dropped.id);
    });

    near = [person(7)];
    act(() => result.current.openColumns());

    await act(async () => {
      requests.forEach(({ reply }) => reply());
      await moved;
    });

    act(() => result.current.openColumns());

    expect(columnsAsked().sort()).toEqual(['p0', 'p7']);
    expect(result.current.columnStatus(false)[person(7)]).toBeUndefined();
    expect(result.current.rows.map(({ id }) => id)).toContain(dropped.id);
  });

  it('reports a failed request for the first card', async () => {
    const { result } = renderBoard();

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));
    requests = [];
    held = true;

    const first = result.current.findFirst(person(80), 'p0-a');

    requests[0].reply(failure());

    await expect(first).rejects.toThrow('down');
  });

  it('finds the card to put a dropped one before', async () => {
    const { result } = renderBoard();

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));
    requests = [];

    expect(await result.current.findFirst(person(80), 'p80-a')).toMatchObject({ id: 'p80-b' });
    expect(requests).toMatchObject([{ column: 'p80', limit: 2 }]);
    expect(await result.current.findFirst(person(1), 'p1-a')).toMatchObject({ id: 'p1-b' });
    expect(requests).toHaveLength(1);
  });

  it('keeps a card dropped there while its first page was on the way', async () => {
    const { result } = renderBoard();

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));
    requests = [];
    held = true;
    near = [person(7)];
    act(() => result.current.openColumns());

    act(() =>
      result.current.setRows((rows) =>
        rows.map((row) => (row.id === 'p0-a' ? { ...row, person: 'p7' } : row)),
      ),
    );

    await answer('p7');

    expect(result.current.rows.filter((row) => row.person === 'p7').map(({ id }) => id)).toEqual([
      'p7-a',
      'p7-b',
      'p0-a',
    ]);
  });

  it('lets the refetch after a drop win over the first page asked for before it', async () => {
    const { result } = renderBoard();

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));
    requests = [];
    held = true;
    near = [person(7)];
    act(() => result.current.openColumns());

    const [first] = requests;

    server = server.map((row) => (row.id === 'p0-a' ? { ...row, person: 'p7' } : row));
    held = false;
    await act(() => result.current.refetchColumns([person(0), person(7)], 'p0-a'));

    await act(async () => {
      first.reply();
      await Promise.resolve();
    });

    expect(result.current.rows.filter((row) => row.person === 'p7').map(({ id }) => id)).toEqual([
      'p0-a',
      'p7-a',
      'p7-b',
    ]);
    expect(result.current.columnStatus(false)[person(7)]).toBeUndefined();
  });

  it('asks for no cards when someone else changes one in a column that has not loaded', async () => {
    server = server.map((row) => ({ ...row, updatedAt: '2026-12-14T00:01:00.000Z' }));

    const onLiveChange = vi.fn();
    const { result } = renderBoard(onLiveChange);

    await waitFor(() => expect(result.current.rows).toHaveLength(SCREEN * 2));
    requests = [];

    act(() =>
      FakeEventSource.last?.listeners.get('changes')?.({
        data: JSON.stringify([
          {
            collection: 'tasks',
            id: 'p90-a',
            operation: 'update',
            updatedAt: '2026-12-14T00:02:00.000Z',
          },
        ]),
      } as MessageEvent<string>),
    );

    await waitFor(() => expect(onLiveChange).toHaveBeenCalled());

    expect(requests).toMatchObject([{ ids: 'p90-a' }]);
  });
});

describe('finding the columns near the screen', () => {
  const WIDTH = 280;

  const drawBoard = (scrollLeft: () => number) => {
    const view = document.createElement('div');

    view.innerHTML = `<div class="frog-board">${Array.from(
      { length: 50 },
      (_, index) => `<section class="frog-board__column" data-column-key="${index}"></section>`,
    ).join('')}</div>`;

    const board = view.firstElementChild!;

    board.getBoundingClientRect = () => new DOMRect(100, 0, 1120, 600);

    board.querySelectorAll('section').forEach((column, index) => {
      column.getBoundingClientRect = () =>
        new DOMRect(100 + index * WIDTH - scrollLeft(), 0, WIDTH, 600);
    });

    return view;
  };

  it('takes the columns on screen and one on each side', () => {
    let left = 0;
    const view = drawBoard(() => left);

    expect(findNearColumns(view)).toEqual(['0', '1', '2', '3', '4']);

    left = WIDTH * 20;

    expect(findNearColumns(view)).toEqual(['19', '20', '21', '22', '23', '24']);
    expect(findNearColumns(document.createElement('div'))).toBeUndefined();
  });

  it('waits for a fast scroll to settle, so it loads none of the columns it passed', () => {
    vi.useFakeTimers();

    let passed: () => void = () => undefined;

    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: () => void) {
          passed = callback;
        }

        disconnect() {}
        observe() {}
      },
    );

    const onNear = vi.fn();
    const view = { current: drawBoard(() => 0) };

    renderHook(() => useNearColumns(view, onNear, []));

    for (let index = 0; index < 30; index += 1) {
      passed();
      vi.advanceTimersByTime(BOARD_NEAR_DELAY / 2);
    }

    expect(onNear).not.toHaveBeenCalled();

    vi.advanceTimersByTime(BOARD_NEAR_DELAY);

    expect(onNear).toHaveBeenCalledTimes(1);
  });
});
