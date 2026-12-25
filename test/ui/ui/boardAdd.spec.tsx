import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown> & { id: number | string };

const state = vi.hoisted(() => ({
  collectionConfig: {} as Record<string, unknown>,
  query: {} as Record<string, unknown>,
  refetched: [] as string[][],
  sortBy: undefined as string | undefined,
  rows: [] as Record<string, unknown>[],
}));

vi.mock('../../../packages/ui/src/admin/fields/RelationshipCell/provider.client.js', () => ({
  RelationshipProvider: ({ children }: { children: unknown }) => children,
}));

vi.mock('@payloadcms/ui', () => ({
  RelationshipProvider: ({ children }: { children: unknown }) => children,
  useConfig: () => ({
    config: { admin: { dateFormat: 'MMM d' }, routes: { api: '/api' } },
    getEntityConfig: () => state.collectionConfig,
  }),
  useListQuery: () => ({ query: state.query }),
  useTableColumns: () => ({ columns: [] }),
  useTranslation: () => ({
    i18n: { fallbackLanguage: 'en', language: 'en', t: (key: string) => key },
  }),
}));

vi.mock('@payloadcms/ui/shared', () => ({
  formatDocTitle: ({ data }: { data: Row }) => String(data.title ?? data.id),
}));

Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
  configurable: true,
  get: () => 1000,
});

Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 272 });

HTMLElement.prototype.getBoundingClientRect = function () {
  return {
    bottom: 1000,
    height: 1000,
    left: 0,
    right: 272,
    top: 0,
    width: 272,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  };
};

vi.mock('../../../packages/ui/src/admin/views/Board/useBoardRecords.js', () => ({
  useBoardRecords: ({
    filter,
    onLoad,
  }: {
    filter?: unknown;
    onLoad?: (where: unknown) => void;
  }) => {
    const [rows, setRows] = useState<Row[]>(state.rows as Row[]);
    const [where, setWhere] = useState<unknown>(undefined);

    useEffect(() => {
      onLoad?.(filter);
      void Promise.resolve().then(() => setWhere(filter));
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the mock loads once, as the board's first load
    }, []);

    return {
      columnStatus: () => ({}),
      data: { columns: {}, where },
      fetchColumn: () => Promise.resolve(),
      isEmpty: rows.length === 0,
      refetchColumns: (keys: string[]) => {
        state.refetched.push(keys);
        const sortBy = state.sortBy;

        if (sortBy) {
          setRows((current) =>
            [...current].sort((a, b) => String(a[sortBy]).localeCompare(String(b[sortBy]))),
          );
        }

        return Promise.resolve();
      },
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
  useSaveRecord: () => () => Promise.resolve({}),
}));

vi.mock('../../../packages/ui/src/admin/views/notify.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNotify: () => ({ error: () => undefined }),
}));

vi.mock('../../../packages/ui/src/admin/views/records/recordLabels.js', () => ({
  useRecordLabels: () => () => ({ plural: 'tasks', singular: 'task' }),
}));

const undoRemove = vi.hoisted(() => vi.fn((value: unknown) => value));

vi.mock('../../../packages/ui/src/admin/views/undo/useUndoableChange.js', () => ({
  useUndoableChange: () => ({
    offer: () => undefined,
    record: (value: unknown) => value,
    remove: undoRemove,
  }),
}));

vi.mock('../../../packages/ui/src/admin/views/states/useViewStates.js', () => ({
  useViewStates: () => ({ covering: false, loading: false, overlay: null, status: null }),
}));

vi.mock('../../../packages/ui/src/admin/views/states/ViewStates.js', () => ({
  ViewError: () => null,
}));

const panelCreate = vi.hoisted(() => vi.fn());

vi.mock('../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js', () => ({
  useRecordPanel: () => ({ create: panelCreate }),
  useRecordPanelEvents: () => undefined,
}));

vi.mock('../../../packages/ui/src/admin/views/Board/useBoardColumnState.js', async () => {
  const { useState: useReactState } = await import('react');

  return {
    useBoardColumnState: ({ initial }: { initial: unknown }) => useReactState(initial),
  };
});

vi.mock('../../../packages/ui/src/admin/views/Board/BoardDocumentCard.js', () => ({
  BoardDocumentCard: ({ row }: { row: Row }) => (
    <div className="frog-board__card board-test-card" data-id={String(row.id)}>
      {String(row.title)}
    </div>
  ),
}));

vi.mock('../../../packages/ui/src/admin/views/cards/blocks/CardContext.client.js', () => ({
  CardProvider: ({ children }: { children: unknown }) => children,
  useCardContext: () => ({ collectionConfig: state.collectionConfig }),
}));

import { BoardViewClient } from '../../../packages/ui/src/admin/views/Board/BoardView.client';
import { ColumnTotal } from '../../../packages/ui/src/admin/views/Board/ColumnTotals.client';
import { DefaultColumnHeader } from '../../../packages/ui/src/board/ColumnHeader';

const statusField = {
  name: 'status',
  type: 'select',
  options: [
    { label: 'To do', value: 'todo' },
    { label: 'Done', value: 'done' },
  ],
};

const tasksConfig = (fields: unknown[] = [{ name: 'title', type: 'text' }, statusField]) => ({
  admin: { useAsTitle: 'title' },
  fields,
  slug: 'tasks',
});

const statusColumns = [
  { key: 'string:todo', kind: 'option' as const, label: 'To do', value: 'todo' },
  { key: 'string:done', kind: 'option' as const, label: 'Done', value: 'done' },
];

type Call = { body: Record<string, unknown>; method: string; url: string };

function stubFetch() {
  const calls: Call[] = [];
  let id = 100;

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => Promise.resolve(respond(url, init))),
  );

  function respond(url: string, init: RequestInit) {
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    calls.push({ body, method: init.method ?? 'GET', url });

    if (url.includes('/aggregate')) {
      const count = body.where ? 1 : 5;

      return new Response(
        JSON.stringify({
          groups: [{ group: { status: 'todo' }, values: { amount: count * 100, count } }],
        }),
      );
    }

    if (url.startsWith('/api/projects?')) {
      return new Response(JSON.stringify({ docs: [{ id: 5, title: 'Website' }] }));
    }

    if (url.includes('/reorder')) return new Response(JSON.stringify({ success: true }));

    if (init.method === 'POST' && url.startsWith('/api/tasks?')) {
      id += 1;

      return new Response(JSON.stringify({ doc: { ...body, _order: `a${id}`, id } }));
    }

    return new Response(JSON.stringify({}));
  }

  return calls;
}

function renderBoard(
  props: Partial<Parameters<typeof BoardViewClient>[0]> & {
    fields?: unknown[];
    query?: Record<string, unknown>;
    rows?: Row[];
    sortBy?: string;
    trash?: boolean;
  } = {},
) {
  const { fields, query, rows, sortBy, trash, ...rest } = props;

  state.collectionConfig = { ...tasksConfig(fields), trash };
  state.query = query ?? { sort: '_order' };

  state.rows = rows ?? [
    { _order: 'a1', id: 't1', status: 'todo', title: 'Alpha' },
    { _order: 'a2', id: 't2', status: 'todo', title: 'Beta' },
  ];

  state.sortBy = sortBy;
  state.refetched = [];

  return render(
    <BoardViewClient
      canCreate
      canToggleDone={false}
      canUpdate
      collectionSlug="tasks"
      columnState={{ collapsed: [], hidden: [] }}
      columns={statusColumns}
      deleteMode="trash"
      groupBy="status"
      inlineAdd={{ groupRequired: false, inline: true, required: [] }}
      limit={20}
      orderField="_order"
      thumbnail={{} as never}
      viewSlug="board"
      {...rest}
    />,
  );
}

const column = (container: HTMLElement, label: string) =>
  Array.from(container.querySelectorAll<HTMLElement>('.frog-board__column')).find(
    (section) => section.getAttribute('aria-label') === label,
  )!;

async function typeAndEnter(input: HTMLElement, title: string) {
  fireEvent.change(input, { target: { value: title } });

  fireEvent.keyDown(input, { key: 'Enter' });
  await act(() => Promise.resolve());
}

const posts = (calls: Call[]) =>
  calls.filter(({ method, url }) => method === 'POST' && url.startsWith('/api/tasks?'));

describe('BoardView: header "+" at the top', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    panelCreate.mockReset();
  });

  it('opens the next draft below the card just saved at position 1', async () => {
    const calls = stubFetch();
    const { container, getByRole } = renderBoard();

    const todo = column(container, 'To do');

    fireEvent.click(getByRole('button', { name: 'Add to To do' }));

    await typeAndEnter(todo.querySelector('.frog-board__inline-input')!, 'Ship it');

    await waitFor(() => expect(calls.some(({ url }) => url.includes('/reorder'))).toBe(true));

    await waitFor(() =>
      expect(todo.querySelector('.board-test-card')?.textContent).toBe('Ship it'),
    );

    const reorder = calls.find(({ url }) => url.includes('/reorder'))!;

    expect(reorder.body).toMatchObject({
      docsToMove: ['101'],
      newKeyWillBe: 'less',
      target: { id: 't1' },
    });

    const saved = todo.querySelector<HTMLElement>('.board-test-card')!;
    const draft = todo.querySelector<HTMLElement>('.frog-board__inline-input')!;

    expect(draft).not.toBeNull();
    expect(saved.compareDocumentPosition(draft) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      Array.from(todo.querySelectorAll('.board-test-card')).map((card) => card.textContent),
    ).toEqual(['Ship it', 'Alpha', 'Beta']);
  });

  it('keeps three quick top adds in the order they were typed', async () => {
    const calls = stubFetch();
    const { container, getByRole } = renderBoard();
    const todo = column(container, 'To do');

    fireEvent.click(getByRole('button', { name: 'Add to To do' }));

    for (const title of ['A', 'B', 'C']) {
      const input = Array.from(
        todo.querySelectorAll<HTMLInputElement>('.frog-board__inline-input'),
      ).find((candidate) => !candidate.readOnly)!;

      await typeAndEnter(input, title);
    }

    await waitFor(() =>
      expect(calls.filter(({ url }) => url.includes('/reorder'))).toHaveLength(3),
    );

    await act(() => Promise.resolve());

    const cards = () =>
      Array.from(todo.querySelectorAll('.board-test-card')).map((card) => card.textContent);

    expect(cards()).toEqual(['A', 'B', 'C', 'Alpha', 'Beta']);
    expect(
      calls
        .filter(({ url }) => url.includes('/reorder'))
        .map(({ body }) => [body.newKeyWillBe, (body.target as { id: string }).id]),
    ).toEqual([
      ['less', 't1'],
      ['greater', '101'],
      ['greater', '102'],
    ]);

    const input = todo.querySelector<HTMLElement>('.frog-board__inline-input')!;
    const last = Array.from(todo.querySelectorAll<HTMLElement>('.board-test-card'))[2];

    expect(last.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('on a sorted board, puts the saved card in its sort position, not at the top', async () => {
    stubFetch();
    const { container, getByRole } = renderBoard({ query: { sort: 'title' }, sortBy: 'title' });

    fireEvent.click(getByRole('button', { name: 'Add to To do' }));

    const todo = column(container, 'To do');

    await typeAndEnter(todo.querySelector('.frog-board__inline-input')!, 'Zed');

    await waitFor(() =>
      expect(
        Array.from(todo.querySelectorAll('.board-test-card')).map((card) => card.textContent),
      ).toContain('Zed'),
    );

    await act(() => Promise.resolve());

    expect(
      Array.from(todo.querySelectorAll('.board-test-card')).map((card) => card.textContent),
    ).toEqual(['Alpha', 'Beta', 'Zed']);
  });
});

describe('BoardView: what a new card is created with', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    panelCreate.mockReset();
  });

  it('keeps a pinned value beside a nested group field in the same group', async () => {
    const calls = stubFetch();
    const fields = [
      { name: 'title', type: 'text' },
      {
        name: 'meta',
        type: 'group',
        fields: [{ ...statusField }, { name: 'owner', type: 'relationship', relationTo: 'users' }],
      },
    ];

    const { container, getByRole } = renderBoard({
      fields,
      groupBy: 'meta.status',
      query: { sort: '_order', where: { or: [{ and: [{ 'meta.owner': { equals: '5' } }] }] } },
      rows: [{ _order: 'a1', id: 't1', meta: { status: 'todo' }, title: 'Alpha' }],
    });

    fireEvent.click(getByRole('button', { name: 'Add a card to To do' }));

    const todo = column(container, 'To do');

    await typeAndEnter(todo.querySelector('.frog-board__inline-input')!, 'Ship it');
    await waitFor(() => expect(posts(calls)).toHaveLength(1));

    expect(posts(calls)[0].body).toMatchObject({
      meta: { owner: 5, status: 'todo' },
      title: 'Ship it',
    });
  });

  it('lets the column win over a filter on the group field, including the no-value column', async () => {
    const calls = stubFetch();
    const { container, getByRole } = renderBoard({
      query: {
        sort: '_order',
        where: { and: [{ status: { equals: 'todo' } }, { title: { like: 'x' } }] },
      },
      rows: [
        { _order: 'a1', id: 't1', status: 'todo', title: 'Alpha' },
        { _order: 'a2', id: 't2', title: 'Loose' },
      ],
    });

    fireEvent.click(getByRole('button', { name: 'Add a card to Done' }));

    await typeAndEnter(
      column(container, 'Done').querySelector('.frog-board__inline-input')!,
      'In done',
    );

    fireEvent.click(getByRole('button', { name: 'Add a card to Uncategorized' }));

    await typeAndEnter(
      column(container, 'Uncategorized').querySelector('.frog-board__inline-input')!,
      'In none',
    );

    await waitFor(() => expect(posts(calls)).toHaveLength(2));

    expect(posts(calls)[0].body).toMatchObject({ status: 'done', title: 'In done' });
    expect(posts(calls)[1].body).toMatchObject({ status: null, title: 'In none' });
  });
});

describe('BoardView: the required fields a new card asks for', () => {
  const zone = process.env.TZ;

  afterEach(() => {
    process.env.TZ = zone;
    vi.unstubAllGlobals();
  });

  const code = { name: 'code', required: true, type: 'text' };
  const due = { name: 'due', label: 'Due', required: true, type: 'date' };
  const project = {
    name: 'project',
    label: 'Project',
    relationTo: 'projects',
    required: true,
    type: 'relationship',
  };

  async function openCard(...asked: { label?: false | string; name: string }[]) {
    const calls = stubFetch();
    const user = userEvent.setup();
    const { container } = renderBoard({
      fields: [{ name: 'title', type: 'text' }, statusField, ...asked],
      inlineAdd: {
        groupRequired: false,
        inline: true,
        required: asked.map(({ name }) => ({ path: name, pickable: true })),
      },
    });

    await user.click(screen.getByRole('button', { name: 'Add a card to To do' }));

    return { calls, card: () => container.querySelector('.frog-board__inline'), user };
  }

  const title = () => screen.getByRole('textbox', { name: 'Card title' });

  it('saves the day the person picked', async () => {
    process.env.TZ = 'Pacific/Auckland';

    const { calls, user } = await openCard(due);

    await user.type(title(), 'Ship it');
    await user.click(screen.getByRole('button', { name: 'Choose due' }));
    await user.type(screen.getByRole('textbox', { name: 'Type a date' }), '2026-12-12{Enter}');
    await user.type(title(), '{Enter}');
    await waitFor(() => expect(posts(calls)).toHaveLength(1));

    expect(posts(calls)[0].body).toMatchObject({
      due: '2026-12-11T23:00:00.000Z',
      title: 'Ship it',
    });
  });

  it('keeps an empty card open while its menu is, and after Escape in the menu', async () => {
    const { card, user } = await openCard(project);

    await user.click(screen.getByRole('button', { name: 'Choose project' }));
    await user.click(await screen.findByRole('combobox', { name: 'Filter Project' }));

    expect(card()).not.toBeNull();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('combobox')).toBeNull();
    expect(card()).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Choose project' }));

    await user.keyboard('{Escape}');

    expect(card()).toBeNull();
  });

  it('closes the menu on a click outside, then the empty card on the next', async () => {
    const { card, user } = await openCard(project);

    await user.click(screen.getByRole('button', { name: 'Choose project' }));
    await screen.findByRole('option', { name: 'Website' });
    await user.click(document.body);

    expect(screen.queryByRole('combobox')).toBeNull();
    expect(card()).not.toBeNull();

    await user.click(document.body);

    expect(card()).toBeNull();
  });

  it('goes straight from one open menu to another field', async () => {
    const { user } = await openCard(project, due);

    await user.click(screen.getByRole('button', { name: 'Choose project' }));
    await user.click(screen.getByRole('button', { name: 'Choose due' }));

    const typed = screen.getByRole('textbox', { name: 'Type a date' });

    expect(screen.queryByRole('combobox')).toBeNull();
    expect(document.activeElement).toBe(typed);

    await user.click(title());

    expect(screen.queryByRole('textbox', { name: 'Type a date' })).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it('asks for the field, then keeps the pick, by name, on the next card', async () => {
    const { calls, user } = await openCard(project);

    await user.type(title(), 'First{Enter}');

    expect(screen.getByRole('alert').textContent).toBe('Choose a project');
    expect(posts(calls)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Choose project' }));
    await user.click(await screen.findByRole('option', { name: 'Website' }));
    await user.type(title(), '{Enter}');
    await waitFor(() => expect(posts(calls)).toHaveLength(1));

    expect(posts(calls)[0].body).toMatchObject({ project: 5, title: 'First' });
    expect(await screen.findByRole('button', { name: 'Project: Website' })).toBeTruthy();
  });

  it('saves on Enter right after the last field is picked', async () => {
    const { calls, user } = await openCard(project);

    await user.type(title(), 'First');
    await user.tab();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('option', { name: 'Website' }));

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Project: Website' }));

    await user.keyboard('{Enter}');
    await waitFor(() => expect(posts(calls)).toHaveLength(1));

    expect(posts(calls)[0].body).toMatchObject({ project: 5, title: 'First' });
  });

  it('names a field with `label: false` after its path', async () => {
    await openCard({ ...project, label: false }, { ...code, label: false });

    expect(screen.getByRole('button', { name: 'Choose project' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'code' })).toBeTruthy();
  });
});

describe('BoardView: more top adds and totals', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    panelCreate.mockReset();
  });

  it('sends one filtered aggregate request on load when a ColumnTotal is on the board', async () => {
    const calls = stubFetch();
    const { container } = renderBoard({
      ColumnHeader: ({ column: info, count }) => (
        <DefaultColumnHeader column={info} count={count}>
          <ColumnTotal column={info} field="amount" op="sum" />
        </DefaultColumnHeader>
      ),
      fields: [{ name: 'title', type: 'text' }, statusField, { name: 'amount', type: 'number' }],
      filter: { project: { equals: 1 } },
    });

    await waitFor(() =>
      expect(
        column(container, 'To do').querySelector('.frog-board__column-count')?.textContent,
      ).toBe('1'),
    );

    await act(() => Promise.resolve());

    const aggregates = calls.filter(({ url }) => url.includes('/aggregate'));

    expect(column(container, 'To do').querySelector('.frog-board__column-count')?.textContent).toBe(
      '1',
    );
    expect(aggregates.map(({ body }) => body.where ?? null)).toEqual([{ project: { equals: 1 } }]);
  });
});

describe('BoardView: Undo of an add', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    undoRemove.mockClear();
  });

  it.each([
    { deleteMode: 'permanent' as const, trash: false },
    { deleteMode: 'trash' as const, trash: true },
  ])('removes the card the way the user may delete it ($deleteMode)', async (row) => {
    stubFetch();

    const { container, getByRole } = renderBoard({ deleteMode: row.deleteMode, trash: true });

    fireEvent.click(getByRole('button', { name: 'Add a card to To do' }));

    await typeAndEnter(
      column(container, 'To do').querySelector('.frog-board__inline-input')!,
      'Ship it',
    );

    await waitFor(() => expect(undoRemove).toHaveBeenCalled());

    expect(undoRemove.mock.lastCall?.[0]).toMatchObject({ trash: row.trash });
  });

  it('offers no Undo when the user may neither trash nor delete the card', async () => {
    const calls = stubFetch();

    const { container, getByRole } = renderBoard({ deleteMode: undefined, trash: true });

    fireEvent.click(getByRole('button', { name: 'Add a card to To do' }));

    await typeAndEnter(
      column(container, 'To do').querySelector('.frog-board__inline-input')!,
      'Ship it',
    );

    await waitFor(() => expect(posts(calls)).toHaveLength(1));

    await waitFor(() =>
      expect(
        Array.from(column(container, 'To do').querySelectorAll('.board-test-card')).map(
          (card) => card.textContent,
        ),
      ).toContain('Ship it'),
    );

    expect(undoRemove).not.toHaveBeenCalled();
  });
});
