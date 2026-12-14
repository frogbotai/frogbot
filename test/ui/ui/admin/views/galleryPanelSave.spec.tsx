import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

type Event = { doc: Record<string, unknown>; operation: string; type: string };

const mocks = vi.hoisted(() => ({
  handler: undefined as undefined | ((event: Event) => void),
  liveRows: [] as Array<Record<string, unknown>>,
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
  useLiveRefresh: () => vi.fn(),
}));

const { GalleryViewClient } =
  await import('../../../../../packages/ui/src/admin/views/Gallery/GalleryView.client.js');

describe('gallery after a panel save', () => {
  it('patches the card at once, then reloads so a record that left the filter goes', async () => {
    render(
      <GalleryViewClient
        canToggleDone={false}
        collectionSlug="tasks"
        docs={[{ id: 1, status: 'active', title: 'A', updatedAt: '2026-01-01T00:00:00.000Z' }]}
        filter={{ status: { equals: 'active' } }}
        thumbnail={{} as never}
      />,
    );

    await act(async () => {
      mocks.handler?.({
        doc: { id: 1, status: 'archived', title: 'A', updatedAt: '2026-01-02T00:00:00.000Z' },
        operation: 'update',
        type: 'saved',
      });

      await Promise.resolve();
    });

    expect(mocks.liveRows[0]?.updatedAt).toBe('2026-01-02T00:00:00.000Z');

    expect(screen.getByTestId('card-1').textContent).toBe('A|archived');
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
});
