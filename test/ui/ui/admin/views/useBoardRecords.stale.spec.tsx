import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useBoardRecords } from '../../../../../packages/ui/src/admin/views/Board/useBoardRecords';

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

function columnOf(body: string): string {
  for (const [key, value] of new URLSearchParams(body)) {
    if (key.endsWith('[status][equals]')) return value;
  }

  return '';
}

afterEach(() => vi.unstubAllGlobals());

describe('board column refetches answered out of order', () => {
  it('keeps the card where the later move put it when the earlier refetch lands last', async () => {
    let server: Row = { id: 'x', status: 'backlog', title: 'X' };
    let hold = false;
    const held: (() => void)[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const column = columnOf(String(init.body));
        const docs = server.status === column ? [{ ...server }] : [];
        const reply = () =>
          new Response(JSON.stringify({ docs, hasNextPage: false }), { status: 200 });

        if (!hold) return Promise.resolve(reply());

        return new Promise<Response>((resolve) => held.push(() => resolve(reply())));
      }),
    );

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

    server = { ...server, status: 'done' };
    act(() => result.current.setRows((rows) => rows.map((row) => ({ ...row, status: 'done' }))));
    hold = true;

    let first: Promise<void> | undefined;

    act(() => {
      first = result.current.refetchColumns(['backlog', 'done'], 'x');
    });

    await waitFor(() => expect(held).toHaveLength(2));

    server = { ...server, status: 'backlog' };
    hold = false;

    act(() => result.current.setRows((rows) => rows.map((row) => ({ ...row, status: 'backlog' }))));

    await act(async () => {
      await result.current.refetchColumns(['done', 'backlog'], 'x');
    });

    expect(result.current.rows.find((row) => row.id === 'x')?.status).toBe('backlog');

    await act(async () => {
      held.forEach((release) => release());
      await first;
    });

    expect(result.current.rows.filter((row) => row.id === 'x')).toEqual([
      { id: 'x', status: 'backlog', title: 'X' },
    ]);
  });
});
