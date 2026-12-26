import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useBoardRecords } from '../../../../../packages/ui/src/admin/views/Board/useBoardRecords';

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

type LiveRow = { id: string; status?: string; title: string; updatedAt: string };

const columns = [
  { key: 'string:backlog', label: 'Backlog', value: 'backlog' },
  { key: 'string:done', label: 'Done', value: 'done' },
];

const card = (id: string, status: string, minute = 1): LiveRow => ({
  id,
  status,
  title: `Card ${id}`,
  updatedAt: `2026-12-14T00:0${minute}:00.000Z`,
});

function columnOf(body: string): string {
  for (const [key, value] of new URLSearchParams(body)) {
    if (key.endsWith('[status][equals]')) return value;
  }

  return '';
}

describe('board columns keep their loaded length', () => {
  let server: LiveRow[];
  let holdRefetch: boolean;
  const held: (() => void)[] = [];

  beforeEach(() => {
    FakeEventSource.all = [];
    server = [];
    holdRefetch = false;
    held.length = 0;
    vi.stubGlobal('EventSource', FakeEventSource);

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const params = new URLSearchParams(String(init.body));
        const limit = Number(params.get('limit'));
        const page = Number(params.get('page') ?? 1);
        const ids = [...params].find(([key]) => key.endsWith('[id][in]'))?.[1].split(',');
        const docs = ids
          ? server.filter((row) => ids.includes(row.id))
          : server.filter((row) => (row.status ?? '') === columnOf(String(init.body)));

        const body = ids
          ? { docs, hasNextPage: false }
          : {
              docs: docs.slice((page - 1) * limit, page * limit),
              hasNextPage: docs.length > page * limit,
            };

        const reply = () => new Response(JSON.stringify(body), { status: 200 });

        if (!ids && holdRefetch && page === 1) {
          return new Promise<Response>((resolve) => held.push(() => resolve(reply())));
        }

        return Promise.resolve(reply());
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps page 2 that loaded while a live refetch of the column was in flight', async () => {
    server = Array.from({ length: 25 }, (_, index) => card(`c${index}`, 'backlog'));

    const { result } = renderHook(() =>
      useBoardRecords({
        collectionSlug: 'tasks',
        columns,
        groupBy: 'status',
        limit: 10,
        near: () => columns.map(({ key }) => key),
      }),
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.rows).toHaveLength(10);

    holdRefetch = true;
    server[3] = { ...server[3], title: 'Renamed', updatedAt: '2026-12-14T00:02:00.000Z' };

    act(() =>
      FakeEventSource.all[0]?.emit(
        'changes',
        JSON.stringify([
          { collection: 'tasks', id: 'c3', operation: 'update', updatedAt: server[3].updatedAt },
        ]),
      ),
    );

    await waitFor(() => expect(held.length).toBeGreaterThan(0), { timeout: 3000 });

    await act(async () => {
      await result.current.fetchColumn('string:backlog', 2);
    });

    expect(result.current.rows).toHaveLength(20);

    await act(async () => {
      held.forEach((release) => release());
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(result.current.rows.find((row) => row.id === 'c3')?.title).toBe('Renamed'),
    );

    expect(result.current.rows).toHaveLength(20);
    expect(result.current.data?.columns['string:backlog']).toEqual({ hasMore: true, page: 2 });
  });
});
