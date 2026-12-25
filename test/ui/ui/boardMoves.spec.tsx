import { act, render, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown> & { id: number | string };

type BoardProps = {
  onMove: (move: { from: string | null; row: Row; to: string | null }) => Promise<void>;
  rows: Row[];
  totals?: Record<string, number>;
};

type Deferred = { reject: (error: unknown) => void; resolve: (doc: Row) => void };

const state = vi.hoisted(() => ({
  board: undefined as BoardProps | undefined,
  onPanelEvent: undefined as ((event: Record<string, unknown>) => void) | undefined,
  offers: [] as { changes: { onReverted: (doc: Row) => Promise<void> }[] }[],
  onSave: undefined as ((doc: Row) => void) | undefined,
  saves: [] as Deferred[],
}));

vi.mock('../../../packages/ui/src/admin/fields/RelationshipCell/provider.client.js', () => ({
  RelationshipProvider: ({ children }: { children: unknown }) => children,
}));

vi.mock('@payloadcms/ui', () => ({
  RelationshipProvider: ({ children }: { children: unknown }) => children,
  useConfig: () => ({
    config: { admin: { dateFormat: 'MMM d' }, routes: { api: '/api' } },
    getEntityConfig: () => ({
      admin: { useAsTitle: 'title' },
      fields: [{ name: 'title', type: 'text' }, statusField],
      slug: 'tasks',
    }),
  }),
  useListQuery: () => ({ query: { sort: 'title' } }),
  useTableColumns: () => ({ columns: [] }),
  useTranslation: () => ({
    i18n: { fallbackLanguage: 'en', language: 'en', t: (key: string) => key },
  }),
}));

vi.mock('@payloadcms/ui/shared', () => ({
  formatDocTitle: ({ data }: { data: Row }) => String(data.title ?? data.id),
}));

vi.mock('../../../packages/ui/src/board/Board.js', () => ({
  Board: (props: BoardProps) => {
    state.board = props;

    return (
      <div>
        {['string:todo', 'string:doing', 'string:review'].map((key) => (
          <output data-key={key} key={key}>
            {props.totals?.[key] ?? ''}
          </output>
        ))}
      </div>
    );
  },
}));

vi.mock('../../../packages/ui/src/admin/views/Board/useBoardRecords.js', () => ({
  useBoardRecords: ({ onLoad }: { onLoad?: (where: unknown) => void }) => {
    const [rows, setRows] = useState<Row[]>([
      { id: 'a', status: 'todo', title: 'Alpha' },
      { id: 'b', status: 'doing', title: 'Beta' },
      { id: 'c', status: 'review', title: 'Gamma' },
    ]);

    useEffect(() => {
      onLoad?.(undefined);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the mock loads once, as the board's first load
    }, []);

    return {
      columnStatus: () => ({}),
      data: { columns: {} },
      fetchColumn: () => Promise.resolve(),
      isEmpty: false,
      refetchColumns: () => Promise.resolve(),
      removeRow: (id: Row['id']) => setRows((current) => current.filter((row) => row.id !== id)),
      rows,
      setRows,
      upsertRow: (doc: Row) =>
        setRows((current) =>
          current.some((row) => row.id === doc.id)
            ? current.map((row) => (row.id === doc.id ? doc : row))
            : [...current, doc],
        ),
    };
  },
}));

vi.mock('../../../packages/ui/src/admin/views/records/saveRecord.js', () => ({
  useSaveRecord: () => () =>
    new Promise<Row>((resolve, reject) => state.saves.push({ reject, resolve })),
}));

vi.mock('../../../packages/ui/src/admin/views/notify.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNotify: () => ({ error: () => undefined }),
}));

vi.mock('../../../packages/ui/src/admin/views/records/recordLabels.js', () => ({
  useRecordLabels: () => () => ({ plural: 'tasks', singular: 'task' }),
}));

vi.mock('../../../packages/ui/src/admin/views/undo/useUndoableChange.js', () => ({
  useUndoableChange: () => ({
    offer: (offer: (typeof state.offers)[number]) => {
      state.offers.push(offer);
    },
    record: (value: unknown) => value,
    remove: (value: unknown) => value,
  }),
}));

vi.mock('../../../packages/ui/src/admin/views/states/useViewStates.js', () => ({
  useViewStates: () => ({ covering: false, loading: false, overlay: null, status: null }),
}));

vi.mock('../../../packages/ui/src/admin/views/states/ViewStates.js', () => ({
  ViewError: () => null,
}));

vi.mock('../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  useRecordPanel: () => ({ create: () => undefined }),
  useRecordPanelEvents: (listener: (event: Record<string, unknown>) => void) => {
    state.onPanelEvent = listener;
  },
}));

vi.mock('../../../packages/ui/src/admin/views/Board/useBoardColumnState.js', async () => {
  const { useState: useReactState } = await import('react');

  return {
    useBoardColumnState: ({ initial }: { initial: unknown }) => useReactState(initial),
  };
});

vi.mock('../../../packages/ui/src/admin/views/Board/BoardDocumentCard.js', () => ({
  BoardDocumentCard: () => null,
}));

vi.mock('../../../packages/ui/src/admin/views/cards/blocks/CardContext.client.js', () => ({
  CardProvider: ({ children, onSave }: { children: unknown; onSave: (doc: Row) => void }) => {
    state.onSave = onSave;

    return children;
  },
}));

import { BoardViewClient } from '../../../packages/ui/src/admin/views/Board/BoardView.client';

const statusField = {
  name: 'status',
  type: 'select',
  options: [
    { label: 'To do', value: 'todo' },
    { label: 'Doing', value: 'doing' },
    { label: 'Review', value: 'review' },
  ],
};

const statusColumns = statusField.options.map(({ label, value }) => ({
  key: `string:${value}`,
  kind: 'option' as const,
  label,
  value,
}));

function stubAggregate(server: Record<string, number>) {
  const aggregates: string[] = [];

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (!url.endsWith('/aggregate')) {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'b', status: 'doing', title: 'Beta 2' })),
        );
      }

      aggregates.push(url);

      return Promise.resolve(
        new Response(
          JSON.stringify({
            groups: Object.entries(server).map(([status, count]) => ({
              group: { status },
              values: { count },
            })),
          }),
        ),
      );
    }),
  );

  return aggregates;
}

function renderBoard() {
  state.offers = [];
  state.saves = [];

  return render(
    <BoardViewClient
      canCreate={false}
      canToggleDone={false}
      canUpdate
      collectionSlug="tasks"
      columnState={{ collapsed: [], hidden: [] }}
      columns={statusColumns}
      deleteMode="permanent"
      groupBy="status"
      inlineAdd={{ groupRequired: false, inline: false, required: [] }}
      limit={20}
      orderField="_order"
      thumbnail={false}
      viewSlug="board"
    />,
  );
}

const counts = (container: HTMLElement) =>
  Object.fromEntries(
    [...container.querySelectorAll('output')].map((node) => [
      node.dataset.key!.replace('string:', ''),
      node.textContent,
    ]),
  );

describe('BoardView: column counts while moves save', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the counts on the cards when one save settles while another is still saving', async () => {
    const server = { doing: 1, review: 1, todo: 1 };
    const aggregates = stubAggregate(server);
    const { container } = renderBoard();

    await waitFor(() => expect(counts(container)).toEqual({ doing: '1', review: '1', todo: '1' }));

    const alpha = state.board!.rows.find((row) => row.id === 'a')!;
    let first: Promise<void> | undefined;
    let second: Promise<void> | undefined;

    act(() => {
      first = state.board!.onMove({ from: 'string:todo', row: alpha, to: 'string:doing' });
    });

    act(() => {
      second = state.board!.onMove({
        from: 'string:doing',
        row: { ...alpha, status: 'doing' },
        to: 'string:review',
      });
    });

    expect(counts(container)).toEqual({ doing: '1', review: '2', todo: '0' });

    const before = aggregates.length;

    Object.assign(server, { doing: 2, todo: 0 });

    await act(async () => {
      state.saves[0].resolve({ ...alpha, status: 'doing' });
      await first;
    });

    expect(counts(container)).toEqual({ doing: '1', review: '2', todo: '0' });
    expect(aggregates).toHaveLength(before);

    Object.assign(server, { doing: 1, review: 2 });

    await act(async () => {
      state.saves[1].resolve({ ...alpha, status: 'review' });
      await second;
    });

    expect(aggregates).toHaveLength(before + 1);
    expect(counts(container)).toEqual({ doing: '1', review: '2', todo: '0' });
  });
});

const flush = () => act(() => new Promise((resolve) => setImmediate(resolve)));

describe('BoardView: count refreshes asked for while a move saves', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [
      'a card save',
      () => state.onSave!({ id: 'b', status: 'doing', title: 'Beta 2' }),
      { doing: 2, review: 1, todo: 0 },
    ],
    [
      'a panel save',
      () =>
        state.onPanelEvent!({
          doc: { id: 'b', status: 'doing', title: 'Beta 2' },
          operation: 'update',
          type: 'saved',
        }),
      { doing: 2, review: 1, todo: 0 },
    ],
    [
      'a removed card',
      () => state.onPanelEvent!({ id: 'c', type: 'deleted' }),
      { doing: 2, review: 0, todo: 0 },
    ],
  ])(
    'keeps the moved card counted when %s asks for counts mid-move, then refreshes once',
    async (_name, trigger, after) => {
      const server = { doing: 1, review: 1, todo: 1 };
      const aggregates = stubAggregate(server);
      const { container } = renderBoard();

      await waitFor(() =>
        expect(counts(container)).toEqual({ doing: '1', review: '1', todo: '1' }),
      );

      const alpha = state.board!.rows.find((row) => row.id === 'a')!;
      let move: Promise<void> | undefined;

      act(() => {
        move = state.board!.onMove({ from: 'string:todo', row: alpha, to: 'string:doing' });
      });

      const before = aggregates.length;

      act(() => trigger());
      await flush();

      expect(aggregates).toHaveLength(before);
      expect(counts(container)).toEqual({ doing: '2', review: '1', todo: '0' });

      Object.assign(server, after);

      await act(async () => {
        state.saves[0].resolve({ ...alpha, status: 'doing' });
        await move;
      });

      await flush();

      expect(aggregates).toHaveLength(before + 1);
      expect(counts(container)).toEqual({
        doing: String(after.doing),
        review: String(after.review),
        todo: String(after.todo),
      });
    },
  );

  it("refreshes once with the server's counts when the move fails after a card save asked for counts", async () => {
    const server = { doing: 1, review: 1, todo: 1 };
    const aggregates = stubAggregate(server);
    const { container } = renderBoard();

    await waitFor(() => expect(counts(container)).toEqual({ doing: '1', review: '1', todo: '1' }));

    const alpha = state.board!.rows.find((row) => row.id === 'a')!;
    let move: Promise<void> | undefined;

    act(() => {
      move = state.board!.onMove({ from: 'string:todo', row: alpha, to: 'string:doing' });
    });

    const before = aggregates.length;

    act(() => state.onSave!({ id: 'b', status: 'doing', title: 'Beta 2' }));
    await flush();

    expect(aggregates).toHaveLength(before);

    await act(async () => {
      state.saves[0].reject(new Error('Server error'));
      await move?.catch(() => undefined);
    });

    await flush();

    expect(aggregates).toHaveLength(before + 1);
    expect(counts(container)).toEqual({ doing: '1', review: '1', todo: '1' });
  });

  it('keeps the moved card counted when undoing an earlier move lands mid-move, then refreshes once', async () => {
    const server = { doing: 1, review: 1, todo: 1 };
    const aggregates = stubAggregate(server);
    const { container } = renderBoard();

    await waitFor(() => expect(counts(container)).toEqual({ doing: '1', review: '1', todo: '1' }));

    const [alpha, beta] = ['a', 'b'].map((id) => state.board!.rows.find((row) => row.id === id)!);
    let first: Promise<void> | undefined;

    act(() => {
      first = state.board!.onMove({ from: 'string:doing', row: beta, to: 'string:review' });
    });

    Object.assign(server, { doing: 0, review: 2 });

    await act(async () => {
      state.saves[0].resolve({ ...beta, status: 'review' });
      await first;
    });

    await flush();

    expect(counts(container)).toEqual({ doing: '0', review: '2', todo: '1' });

    let second: Promise<void> | undefined;

    act(() => {
      second = state.board!.onMove({ from: 'string:todo', row: alpha, to: 'string:doing' });
    });

    expect(counts(container)).toEqual({ doing: '1', review: '2', todo: '0' });

    const before = aggregates.length;

    Object.assign(server, { doing: 1, review: 1 });

    await act(async () => {
      await state.offers[0].changes[0].onReverted({ ...beta, status: 'doing' });
    });

    await flush();

    expect(aggregates).toHaveLength(before);
    expect(counts(container)).toEqual({ doing: '1', review: '2', todo: '0' });

    Object.assign(server, { doing: 2, review: 1, todo: 0 });

    await act(async () => {
      state.saves[1].resolve({ ...alpha, status: 'doing' });
      await second;
    });

    await flush();

    expect(aggregates).toHaveLength(before + 1);
    expect(counts(container)).toEqual({ doing: '2', review: '1', todo: '0' });
  });
});

describe('BoardView: count refreshes with no network', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('still offers Undo, and keeps the counts, when the count refresh after a saved move fails', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    const server = { doing: 1, review: 1, todo: 1 };
    const aggregates = stubAggregate(server);
    const { container } = renderBoard();

    process.on('unhandledRejection', onUnhandled);
    await waitFor(() => expect(counts(container)).toEqual({ doing: '1', review: '1', todo: '1' }));

    const alpha = state.board!.rows.find((row) => row.id === 'a')!;
    let move: Promise<void> | undefined;

    act(() => {
      move = state.board!.onMove({ from: 'string:todo', row: alpha, to: 'string:doing' });
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );

    let outcome: unknown = 'resolved';

    await act(async () => {
      state.saves[0].resolve({ ...alpha, status: 'doing' });

      await move?.catch((error: unknown) => {
        outcome = error;
      });
    });

    await flush();

    process.off('unhandledRejection', onUnhandled);

    expect(outcome).toBe('resolved');
    expect(state.offers).toHaveLength(1);
    expect(counts(container)).toEqual({ doing: '2', review: '1', todo: '0' });
    expect(aggregates).toHaveLength(1);
    expect(unhandled).toEqual([]);
  });

  it('counts an undo as done, and keeps the counts, when the count refresh after the revert fails', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    const server = { doing: 1, review: 1, todo: 1 };

    stubAggregate(server);

    const { container } = renderBoard();

    process.on('unhandledRejection', onUnhandled);
    await waitFor(() => expect(counts(container)).toEqual({ doing: '1', review: '1', todo: '1' }));

    const alpha = state.board!.rows.find((row) => row.id === 'a')!;
    let move: Promise<void> | undefined;

    act(() => {
      move = state.board!.onMove({ from: 'string:todo', row: alpha, to: 'string:doing' });
    });

    Object.assign(server, { doing: 2, todo: 0 });

    await act(async () => {
      state.saves[0].resolve({ ...alpha, status: 'doing' });
      await move;
    });

    await flush();

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );

    let outcome: unknown = 'resolved';

    await act(async () => {
      await state.offers[0].changes[0].onReverted({ ...alpha }).catch((error: unknown) => {
        outcome = error;
      });
    });

    await flush();

    process.off('unhandledRejection', onUnhandled);

    expect(outcome).toBe('resolved');
    expect(counts(container)).toEqual({ doing: '2', review: '1', todo: '0' });
    expect(unhandled).toEqual([]);
  });

  it('leaves no unhandled rejection when a drop, a card save or a panel event cannot reach the server', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    const fetch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));

    process.on('unhandledRejection', onUnhandled);
    vi.stubGlobal('fetch', fetch);

    const { container } = renderBoard();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

    const alpha = state.board!.rows.find((row) => row.id === 'a')!;
    let move: Promise<void> | undefined;

    act(() => {
      move = state.board!.onMove({ from: 'string:todo', row: alpha, to: 'string:doing' });
    });

    await act(async () => {
      state.saves[0].reject(new TypeError('Failed to fetch'));
      await move?.catch(() => undefined);
    });

    act(() => state.onSave!({ ...alpha, title: 'Alpha 2' }));
    act(() => state.onPanelEvent!({ doc: alpha, operation: 'update', type: 'saved' }));
    act(() => state.onPanelEvent!({ id: 'b', type: 'deleted' }));

    await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(5));
    await act(() => new Promise((resolve) => setImmediate(resolve)));

    process.off('unhandledRejection', onUnhandled);

    expect(container.querySelectorAll('output')).toHaveLength(3);
    expect(unhandled).toEqual([]);
  });
});
