import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Event = { doc: Record<string, unknown>; operation: string; type: string };

const mocks = vi.hoisted(() => ({
  handler: undefined as undefined | ((event: Event) => void),
  columns: [] as Array<{ accessor: string; active: boolean }>,
  drawn: [] as string[],
  found: [] as Array<Record<string, unknown>>,
  liveApply: undefined as undefined | ((batch: object) => void),
  liveFetch: undefined as undefined | ((ids: string[]) => Promise<unknown>),
  liveRefresh: vi.fn(),
  liveRows: [] as Array<Record<string, unknown>>,
  query: vi.fn(),
}));

vi.mock('@payloadcms/ui', () => ({
  CardGrid: ({
    items,
    renderItem,
  }: {
    items: Array<Record<string, unknown>>;
    renderItem: (row: Record<string, unknown>) => ReactNode;
  }) => (
    <ul>
      {items.map((row) => (
        <li key={String(row.id)}>{renderItem(row)}</li>
      ))}
    </ul>
  ),
  PageControlsComponent: () => null,
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({
      admin: { useAsTitle: 'title' },
      fields: [
        { name: 'title', type: 'text' },
        { name: 'status', type: 'select' },
        { name: 'lead', type: 'relationship', relationTo: 'users' },
        { name: 'owner', type: 'text' },
      ],
      labels: { plural: 'Tasks' },
      slug: 'tasks',
    }),
  }),
  useListQuery: () => ({ query: {} }),
  useTableColumns: () => ({ columns: mocks.columns }),
  useTranslation: () => ({ i18n: { language: 'en' } }),
}));

vi.mock('../../../../../packages/ui/src/admin/fields/RelationshipCell/provider.client.js', () => ({
  RelationshipProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('../../../../../packages/ui/src/admin/views/cards/blocks/CardContext.client.js', () => ({
  CardProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('../../../../../packages/ui/src/admin/views/Gallery/GalleryDocumentCard.js', () => ({
  GalleryDocumentCard: ({
    cardColumns,
    row,
  }: {
    cardColumns: Array<{ accessor: string }>;
    row: Record<string, unknown>;
  }) => {
    mocks.drawn.push(...cardColumns.map(({ accessor }) => `${accessor}:${String(row[accessor])}`));

    return (
      <span
        data-columns={cardColumns.map(({ accessor }) => accessor).join()}
        data-testid={`card-${String(row.id)}`}
      >{`${String(row.title)}|${String(row.status)}`}</span>
    );
  },
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js', () => ({
  useRecordPanelEvents: (handler: (event: Event) => void) => {
    mocks.handler = handler;
  },
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/useLiveRecords.js', () => ({
  useLiveRecords: ({
    apply,
    fetch,
    rows,
  }: {
    apply: (batch: object) => void;
    fetch: (ids: string[]) => Promise<unknown>;
    rows: Array<Record<string, unknown>>;
  }) => {
    mocks.liveApply = apply;
    mocks.liveFetch = fetch;
    mocks.liveRows = rows;
  },
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/useLiveRefresh.js', () => ({
  useLiveRefresh: () => mocks.liveRefresh,
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/findRecords.js', () => ({
  findRecords: ({ query }: { query: unknown }) => {
    mocks.query(query);

    return Promise.resolve({ docs: mocks.found });
  },
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/viewSearch.js', () => ({
  buildViewSearchWhere: () => Promise.resolve(undefined),
}));

const { GalleryViewClient } =
  await import('../../../../../packages/ui/src/admin/views/Gallery/GalleryView.client.js');

const docs = [{ id: 1, status: 'active', title: 'A', updatedAt: '2026-01-01T00:00:00.000Z' }];

const save = async (event: Event) => {
  await act(async () => {
    mocks.handler?.(event);

    await Promise.resolve();
  });
};

const update = (doc: Record<string, unknown>): Event => ({
  doc: { id: 1, title: 'A', updatedAt: '2026-01-02T00:00:00.000Z', ...doc },
  operation: 'update',
  type: 'saved',
});

beforeEach(() => {
  mocks.columns = [];
  mocks.drawn = [];
  mocks.found = [];
  mocks.liveRefresh.mockClear();
  mocks.query.mockClear();
});

describe('gallery after a panel save', () => {
  it('patches the card in place and reloads nothing when the gallery has no filter', async () => {
    render(
      <GalleryViewClient
        canToggleDone={false}
        collectionSlug="tasks"
        docs={docs}
        thumbnail={{} as never}
      />,
    );

    await save(update({ status: 'archived', title: 'B' }));

    expect(screen.getByTestId('card-1').textContent).toBe('B|archived');
    expect(mocks.liveRows[0]?.updatedAt).toBe('2026-01-02T00:00:00.000Z');
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.liveRefresh).not.toHaveBeenCalled();
  });

  it('checks that one record against the filter and drops the card that left it', async () => {
    render(
      <GalleryViewClient
        canToggleDone={false}
        collectionSlug="tasks"
        docs={docs}
        filter={{ status: { equals: 'active' } }}
        thumbnail={{} as never}
      />,
    );

    await save(update({ status: 'archived' }));
    await waitFor(() => expect(mocks.query).toHaveBeenCalled());

    expect(mocks.query).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { and: [{ status: { equals: 'active' } }, { id: { in: ['1'] } }] },
      }),
    );

    await waitFor(() => expect(screen.queryByTestId('card-1')).toBeNull());

    expect(mocks.liveRefresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the card that still matches the filter', async () => {
    mocks.found = [{ ...docs[0], status: 'active', title: 'B' }];

    render(
      <GalleryViewClient
        canToggleDone={false}
        collectionSlug="tasks"
        docs={docs}
        filter={{ status: { equals: 'active' } }}
        thumbnail={{} as never}
      />,
    );

    await save(update({ status: 'active', title: 'B' }));
    await waitFor(() => expect(mocks.query).toHaveBeenCalled());

    expect(screen.getByTestId('card-1').textContent).toBe('B|active');
    expect(mocks.liveRefresh).not.toHaveBeenCalled();
  });

  it('reloads the page for a create or a delete', async () => {
    render(
      <GalleryViewClient
        canToggleDone={false}
        collectionSlug="tasks"
        docs={docs}
        thumbnail={{} as never}
      />,
    );

    await save({ doc: { id: 2, title: 'New' }, operation: 'create', type: 'saved' });
    await save({ doc: {}, id: 1, operation: 'delete', type: 'deleted' } as Event);

    expect(mocks.liveRefresh).toHaveBeenCalledTimes(2);
  });
});

describe('gallery that loads only the fields its cards show', () => {
  const gallery = (select?: Record<string, true>, rows = docs) => (
    <GalleryViewClient
      canToggleDone={false}
      collectionSlug="tasks"
      docs={rows}
      select={select}
      thumbnail={{} as never}
    />
  );

  it('asks for the same fields when a record changes elsewhere', async () => {
    render(gallery({ status: true, title: true }));

    await mocks.liveFetch?.(['1']);

    expect(mocks.query).toHaveBeenCalledWith(
      expect.objectContaining({ select: { status: true, title: true } }),
    );
  });

  it('draws a column just turned on once the rows that hold it arrive', () => {
    mocks.columns = [
      { accessor: 'status', active: true },
      { accessor: 'owner', active: true },
    ];

    const { rerender } = render(gallery({ status: true, title: true }));

    expect(screen.getByTestId('card-1').dataset.columns).toBe('status');

    rerender(
      gallery({ owner: true, status: true, title: true }, [{ ...docs[0], owner: 'Sam' } as never]),
    );

    expect(screen.getByTestId('card-1').dataset.columns).toBe('status,owner');

    expect(new Set(mocks.drawn)).toEqual(new Set(['owner:Sam', 'status:active']));

    rerender(gallery());

    expect(screen.getByTestId('card-1').dataset.columns).toBe('status,owner');
  });

  describe('when a field is turned on while a read is on its way', () => {
    const narrow = { lead: true, status: true, title: true } as const;
    const wideSelect = { ...narrow, owner: true } as const;
    const lead = { id: 2, name: 'Sam' };
    const wide = [{ ...docs[0], lead, owner: 'Sam' }] as never;
    const late = { id: 1, lead, status: 'active', title: 'Late' };

    beforeEach(() => {
      mocks.columns = [
        { accessor: 'status', active: true },
        { accessor: 'owner', active: true },
      ];
    });

    afterEach(() => vi.unstubAllGlobals());

    it.each([
      ['drops a panel save’s narrower read and reloads', wideSelect, 'owner:Sam', 1],
      ['keeps a read of the same fields', { ...narrow }, 'status:active', 0],
    ])('%s', async (_, next, drawn, reloads) => {
      let answer: (value: unknown) => void = () => undefined;

      vi.stubGlobal(
        'fetch',
        vi.fn(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        ),
      );

      const { rerender } = render(gallery(narrow));

      await save(update({ lead: 2, status: 'active' }));
      rerender(gallery(next, wide));

      mocks.drawn = [];

      answer({ json: () => Promise.resolve(late), ok: true });

      await waitFor(() => {
        expect(screen.getByTestId('card-1').textContent).toBe(reloads ? 'A|active' : 'Late|active');
        expect(mocks.liveRefresh).toHaveBeenCalledTimes(reloads);
      });

      rerender(gallery(next, wide));

      expect(mocks.drawn).toContain(drawn);
    });

    it.each([
      ['drops a live update’s narrower read and reloads', wideSelect, 'A|active', 1],
      ['applies a live update of the same fields', { ...narrow }, 'Late|active', 0],
    ])('%s', async (_, next, text, reloads) => {
      const { rerender } = render(gallery(narrow));

      await mocks.liveFetch?.(['1']);
      rerender(gallery(next, wide));
      act(() => mocks.liveApply?.({ docs: [late], missing: [], removed: [] }));

      expect(screen.getByTestId('card-1').textContent).toBe(text);
      expect(mocks.liveRefresh).toHaveBeenCalledTimes(reloads);
    });
  });
});
