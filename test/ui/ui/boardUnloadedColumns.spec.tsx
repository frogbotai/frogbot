import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown> & { id: string };

type BoardProps = {
  columnStatus: Record<string, string>;
  onMove: (move: { from: string | null; row: Row; to: string | null }) => Promise<void>;
  rows: Row[];
};

const state = vi.hoisted(() => ({
  board: undefined as BoardProps | undefined,
  empty: undefined as boolean | undefined,
  errors: [] as unknown[],
}));

const personField = { name: 'person', type: 'text' };

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { admin: { dateFormat: 'MMM d' }, routes: { api: '/api' } },
    getEntityConfig: () => ({
      admin: { useAsTitle: 'title' },
      fields: [{ name: 'title', type: 'text' }, personField],
      slug: 'tasks',
    }),
  }),
  useListQuery: () => ({ query: { sort: '_order' } }),
  usePreferences: () => ({ setPreference: () => Promise.resolve() }),
  useTableColumns: () => ({ columns: [] }),
  useTranslation: () => ({
    i18n: { fallbackLanguage: 'en', language: 'en', t: (key: string) => key },
  }),
}));

vi.mock('@payloadcms/ui/shared', () => ({
  formatDocTitle: ({ data }: { data: Row }) => String(data.title),
}));

vi.mock('../../../packages/ui/src/admin/fields/RelationshipCell/provider.client.js', () => ({
  RelationshipProvider: ({ children }: { children: unknown }) => children,
}));

vi.mock('../../../packages/ui/src/admin/views/Board/nearColumns.js', () => ({
  findNearColumns: () => ['string:p0', 'string:p1'],
  useNearColumns: () => undefined,
}));

vi.mock('../../../packages/ui/src/admin/views/records/useLiveRecords.js', () => ({
  useLiveRecords: () => undefined,
}));

vi.mock('../../../packages/ui/src/admin/views/records/saveRecord.js', () => ({
  useSaveRecord:
    () =>
    ({ id, patch }: { id: string; patch: Row }) => {
      server = server.map((row) => (row.id === id ? { ...row, ...patch } : row));

      return Promise.resolve(server.find((row) => row.id === id));
    },
}));

vi.mock('../../../packages/ui/src/admin/views/notify.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNotify: () => ({ error: (error: unknown) => void state.errors.push(error) }),
}));

vi.mock('../../../packages/ui/src/admin/views/records/recordLabels.js', () => ({
  useRecordLabels: () => () => ({ plural: 'tasks', singular: 'task' }),
}));

vi.mock('../../../packages/ui/src/admin/views/undo/useUndoableChange.js', () => ({
  useUndoableChange: () => ({ offer: () => undefined, record: () => undefined }),
}));

vi.mock('../../../packages/ui/src/admin/views/states/useViewStates.js', () => ({
  useViewStates: ({ isEmpty }: { isEmpty: boolean }) => {
    state.empty = isEmpty;

    return { covering: false, loading: false, overlay: null, status: null };
  },
}));

vi.mock('../../../packages/ui/src/admin/views/states/ViewStates.js', () => ({
  ViewError: () => null,
}));

vi.mock('../../../packages/ui/src/admin/views/Board/BoardDocumentCard.js', () => ({
  BoardDocumentCard: () => null,
}));

vi.mock('../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js', () => ({
  useRecordPanel: () => ({ create: () => undefined }),
  useRecordPanelEvents: () => undefined,
}));

vi.mock('../../../packages/ui/src/admin/views/cards/blocks/CardContext.client.js', () => ({
  CardProvider: ({ children }: { children: unknown }) => children,
}));

vi.mock('../../../packages/ui/src/board/Board.js', () => ({
  Board: (props: BoardProps) => {
    state.board = props;

    return null;
  },
}));

import { BoardViewClient } from '../../../packages/ui/src/admin/views/Board/BoardView.client';

const people = Array.from({ length: 40 }, (_, index) => `p${index}`);

let server: Row[] = [];
let totals: Record<string, number>;
let reorders: Record<string, unknown>[];
let failFirstCard: boolean;
let holdTotals: boolean;

const card = (person: string, name: string): Row => ({
  _order: `a${name}`,
  id: `${person}-${name}`,
  person,
  title: `${person} ${name}`,
});

const boardView = (filter?: Record<string, unknown>, count = people.length) => (
  <BoardViewClient
    canCreate
    canToggleDone={false}
    canUpdate
    collectionSlug="tasks"
    columnState={{ collapsed: [], hidden: [] }}
    deleteMode="permanent"
    filter={filter}
    columns={people
      .slice(0, count)
      .map((value) => ({ key: `string:${value}`, label: value, value }))}
    groupBy="person"
    inlineAdd={{ groupRequired: false, inline: true, required: [] }}
    limit={20}
    orderField="_order"
    thumbnail={false}
    viewSlug="board"
  />
);

const renderBoard = () => render(boardView());

beforeEach(() => {
  server = people.flatMap((person) => [card(person, '1'), card(person, '2')]);
  totals = Object.fromEntries(people.map((person) => [person, 2]));
  reorders = [];
  failFirstCard = false;
  holdTotals = false;
  state.errors = [];

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

      if (url.endsWith('/aggregate')) {
        if (holdTotals) return new Promise<Response>(() => undefined);

        return json({
          groups: Object.entries(totals).map(([person, count]) => ({
            group: { person },
            values: { count },
          })),
        });
      }

      if (url.endsWith('/reorder')) {
        reorders.push(JSON.parse(String(init.body)) as Record<string, unknown>);

        return json({});
      }

      const params = [...new URLSearchParams(String(init.body))];
      const person = params.find(([key]) => key.endsWith('[person][equals]'))?.[1];
      const limit = Number(params.find(([key]) => key === 'limit')?.[1]);
      const docs = server.filter((row) => row.person === person);

      if (failFirstCard && limit === 2) {
        return Promise.resolve(new Response('{"errors":[{"message":"down"}]}', { status: 500 }));
      }

      return json({ docs: docs.slice(0, limit) });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BoardView: columns that have not loaded', () => {
  it('puts a card dropped on one before its first card, and shows the column with it', async () => {
    renderBoard();
    await waitFor(() => expect(state.board?.rows).toHaveLength(4));

    expect(state.board?.columnStatus['string:p30']).toBe('pending');

    const row = state.board!.rows.find(({ id }) => id === 'p0-1')!;

    await act(() => state.board!.onMove({ from: 'string:p0', row, to: 'string:p30' }));

    expect(reorders).toEqual([
      expect.objectContaining({
        docsToMove: ['p0-1'],
        newKeyWillBe: 'less',
        target: { id: 'p30-1', key: 'a1' },
      }),
    ]);

    expect(
      state
        .board!.rows.filter(({ person }) => person === 'p30')
        .map(({ id }) => id)
        .sort(),
    ).toEqual(['p0-1', 'p30-1', 'p30-2']);
    expect(state.board?.columnStatus['string:p30']).toBeUndefined();
  });

  it('loads every column of a board with 20 or fewer, and only the near ones of a larger board', async () => {
    render(boardView(undefined, 20));
    await waitFor(() => expect(state.board?.rows).toHaveLength(40));

    cleanup();
    render(boardView(undefined, 21));
    await waitFor(() => expect(state.board?.rows).toHaveLength(4));

    expect(state.board?.columnStatus['string:p20']).toBe('pending');
  });

  it("reports it when the column's first card can't be found, as a failed move does", async () => {
    failFirstCard = true;
    renderBoard();
    await waitFor(() => expect(state.board?.rows).toHaveLength(4));

    const row = state.board!.rows.find(({ id }) => id === 'p0-1')!;

    await act(() =>
      expect(state.board!.onMove({ from: 'string:p0', row, to: 'string:p30' })).rejects.toThrow(
        'down',
      ),
    );

    expect(state.errors).toHaveLength(1);
    expect(reorders).toEqual([]);
  });

  it("doesn't call a new query empty by the totals of the one before it", async () => {
    totals = {};
    server = [];

    const { rerender } = renderBoard();

    await waitFor(() => expect(state.empty).toBe(true));

    holdTotals = true;
    server = [card('p30', '1')];
    vi.mocked(fetch).mockClear();
    rerender(boardView({ title: { exists: true } }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
    await act(() => Promise.resolve());

    expect(state.empty).toBe(false);
  });

  it('says there are no cards only when the totals agree', async () => {
    server = server.filter(({ person }) => person === 'p30');
    totals = { p30: 2 };
    renderBoard();
    await waitFor(() => expect(state.board?.columnStatus['string:p0']).toBeUndefined());

    expect(state.empty).toBe(false);

    cleanup();
    totals = {};
    server = [];
    renderBoard();

    await waitFor(() => expect(state.empty).toBe(true));
  });
});
