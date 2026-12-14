import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Event = { doc: Record<string, unknown>; operation: string; type: string };

const mocks = vi.hoisted(() => ({
  handler: undefined as undefined | ((event: Event) => void),
  found: [] as Array<Record<string, unknown>>,
  liveRefresh: vi.fn(),
  liveRows: [] as Array<Record<string, unknown>>,
  query: vi.fn(),
  refresh: vi.fn(),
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
      ],
      labels: { plural: 'Tasks' },
      slug: 'tasks',
    }),
  }),
  useListQuery: () => ({ query: {} }),
  useRouter: () => ({ refresh: mocks.refresh }),
  useTableColumns: () => ({ columns: [] }),
  useTranslation: () => ({ i18n: { language: 'en' } }),
}));

vi.mock('../../../../../packages/ui/src/admin/fields/RelationshipCell/provider.client.js', () => ({
  RelationshipProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('../../../../../packages/ui/src/admin/views/cards/blocks/CardContext.client.js', () => ({
  CardProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('../../../../../packages/ui/src/admin/views/Gallery/GalleryDocumentCard.js', () => ({
  GalleryDocumentCard: ({ row }: { row: Record<string, unknown> }) => (
    <span
      data-testid={`card-${String(row.id)}`}
    >{`${String(row.title)}|${String(row.status)}`}</span>
  ),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  useRecordPanelEvents: (handler: (event: Event) => void) => {
    mocks.handler = handler;
  },
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/useLiveRecords.js', () => ({
  useLiveRecords: ({ rows }: { rows: Array<Record<string, unknown>> }) => {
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
  mocks.found = [];
  mocks.liveRefresh.mockClear();
  mocks.query.mockClear();
  mocks.refresh.mockClear();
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
    expect(mocks.refresh).not.toHaveBeenCalled();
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

    expect(mocks.refresh).not.toHaveBeenCalled();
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
    expect(mocks.refresh).not.toHaveBeenCalled();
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

    expect(mocks.refresh).toHaveBeenCalledTimes(2);
  });
});
