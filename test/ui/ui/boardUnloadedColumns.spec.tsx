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
  useNotify: () => ({ error: () => undefined }),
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

vi.mock('../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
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

const card = (person: string, name: string): Row => ({
  _order: `a${name}`,
  id: `${person}-${name}`,
  person,
  title: `${person} ${name}`,
});

const renderBoard = () =>
  render(
    <BoardViewClient
      canCreate
      canDelete
      canTrash={false}
      canToggleDone={false}
      canUpdate
      collectionSlug="tasks"
      columnState={{ collapsed: [], hidden: [] }}
      columns={people.map((value) => ({ key: `string:${value}`, label: value, value }))}
      groupBy="person"
      inlineAdd={{ groupRequired: false, inline: true, required: [] }}
      limit={20}
      orderField="_order"
      thumbnail={false}
      viewSlug="board"
    />,
  );

beforeEach(() => {
  server = people.flatMap((person) => [card(person, '1'), card(person, '2')]);
  totals = Object.fromEntries(people.map((person) => [person, 2]));
  reorders = [];

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

      if (url.endsWith('/aggregate')) {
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
      const docs = server.filter((row) => row.person === person);

      return json({ docs: docs.slice(0, Number(params.find(([key]) => key === 'limit')?.[1])) });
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
