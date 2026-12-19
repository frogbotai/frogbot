import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { ClientCollectionConfig, Column, PopulateType } from 'payload';
import { type ReactNode, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { BoardCardProps } from '../../../../../packages/ui/src/admin/views/Board/BoardView.client';

let usersTitle = 'name';

const collectionConfig = {
  admin: { custom: { frogbot: { useAsDone: 'done' } }, useAsTitle: 'name' },
  fields: [
    { name: 'name', type: 'text' },
    { name: 'industry', label: 'Industry', type: 'select' },
    { name: 'owner', label: 'Owner', relationTo: 'users', type: 'relationship' },
    { name: 'watchers', hasMany: true, relationTo: 'users', type: 'relationship' },
    { name: 'stage', label: 'Stage', type: 'text' },
    { name: 'status', label: 'Status', type: 'select' },
    { name: 'startDate', type: 'date' },
    { name: 'dueDate', type: 'date' },
    { name: 'dueAt', admin: { date: { pickerAppearance: 'dayAndTime' } }, type: 'date' },
  ],
  labels: { plural: 'Companies', singular: 'Company' },
  slug: 'companies',
} as unknown as ClientCollectionConfig;

vi.mock('@payloadcms/ui', () => ({
  DocumentIcon: () => <svg data-testid="document-icon" />,
  toast: { error: vi.fn() },
  useConfig: () => ({
    config: { admin: { dateFormat: 'PP', user: 'users' }, routes: { api: '/api' } },
    getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) =>
      collectionSlug === 'users' ? { admin: { useAsTitle: usersTitle } } : collectionConfig,
  }),
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
}));

vi.mock('../../../../../packages/ui/src/admin/fields/ViewerTime/index.client.js', () => ({
  useRecordDateContext: () => ({
    locale: 'en-US',
    now: new Date('2026-12-08T15:00:00.000Z'),
    timeZone: 'UTC',
  }),
}));

vi.mock('@payloadcms/ui/shared', () => ({
  formatDocTitle: ({ data }: { data: { name?: string } }) => data.name ?? '',
}));

vi.mock('../../../../../packages/ui/src/admin/fields/FieldCell/index.client.js', () => ({
  FieldCell: ({ cellData, viewType }: { cellData: unknown; viewType: string }) => (
    <span data-view-type={viewType}>{String(cellData)}</span>
  ),
}));

const { RecordCard } = await import('../../../../../packages/ui/src/admin/views/cards/RecordCard');
const { CardProvider } =
  await import('../../../../../packages/ui/src/admin/views/cards/blocks/CardContext.client');

const { AssigneeAvatars } =
  await import('../../../../../packages/ui/src/admin/views/cards/blocks/AssigneeAvatars.client');

const { CardField } =
  await import('../../../../../packages/ui/src/admin/views/cards/blocks/CardField.client');

const { CardMeta } =
  await import('../../../../../packages/ui/src/admin/views/cards/blocks/CardMeta.client');

const { DueDate } =
  await import('../../../../../packages/ui/src/admin/views/cards/blocks/DueDate.client');

const { RecordTitle } =
  await import('../../../../../packages/ui/src/admin/views/cards/blocks/RecordTitle.client');

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    disconnect() {}
    observe() {}
    unobserve() {}
  };
});

function Provider({
  children,
  groupBy,
  onSave = vi.fn(),
  placeholderIcon,
  populate,
}: {
  children: ReactNode;
  groupBy?: string;
  onSave?: (row: Record<string, unknown> & { id: number | string }) => void;
  placeholderIcon?: ReactNode;
  populate?: PopulateType;
}) {
  return (
    <CardProvider
      canToggleDone
      collectionSlug="companies"
      dates={{ due: 'dueDate', start: 'startDate' }}
      groupBy={groupBy}
      onSave={onSave}
      placeholderIcon={placeholderIcon}
      populate={populate}
    >
      {children}
    </CardProvider>
  );
}

const cardColumns = [
  { accessor: 'industry', field: { label: 'Industry', name: 'industry', type: 'select' } },
] as unknown as Column[];

const logo = { id: 1, mimeType: 'image/webp', url: '/api/media/file/logo.webp', width: 256 };

function renderCard(
  props: Partial<Parameters<typeof RecordCard>[0]> = {},
  groupBy?: string,
  placeholderIcon?: ReactNode,
) {
  return render(
    <Provider groupBy={groupBy} placeholderIcon={placeholderIcon}>
      <RecordCard
        cardColumns={cardColumns}
        imageArea="always"
        row={{ id: 'a', industry: 'software', logo, name: 'Lumen Labs' }}
        thumbnail={{ field: 'logo', fit: 'cover', upload: false }}
        viewType="gallery"
        {...props}
      />
    </Provider>,
  );
}

const layoutSpies: { mockRestore: () => void }[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  usersTitle = 'name';

  for (const spy of layoutSpies.splice(0)) spy.mockRestore();
});

describe('RecordCard', () => {
  it('renders the image, done check, title and fields', () => {
    const { container, getByRole } = renderCard();

    expect(container.querySelector('.fb-card__image img')?.getAttribute('src')).toBe(logo.url);
    expect(container.querySelector('.fb-card__image--contain')).toBeNull();
    expect(getByRole('button', { name: 'Mark complete' })).toBeTruthy();
    expect(container.querySelector('.fb-card__title')?.textContent).toBe('Lumen Labs');
    expect(container.querySelector('.fb-card__field-label')?.textContent).toBe('Industry');
    expect(container.querySelector('[data-view-type="gallery"]')?.textContent).toBe('software');
  });

  it('fits the image without cropping with contain', () => {
    const { container } = renderCard({
      thumbnail: { field: 'logo', fit: 'contain', upload: false },
    });

    expect(container.querySelector('.fb-card__image--contain img')).not.toBeNull();
  });

  it("keeps the image area with Payload's document icon when a gallery card has no image", () => {
    const { container, getByTestId } = renderCard({
      row: { id: 'a', industry: 'finance', logo: null, name: 'No logo company' },
    });

    expect(container.querySelector('.fb-card__image img')).toBeNull();
    expect(getByTestId('document-icon')).toBeTruthy();
  });

  it("draws the collection's icon in place of the document icon when a gallery card has no image", () => {
    const { container, getByTestId, queryByTestId } = renderCard(
      { row: { id: 'a', industry: 'finance', logo: null, name: 'No logo company' } },
      undefined,
      <svg data-testid="collection-icon" />,
    );

    expect(
      container.querySelector('.fb-card__image [data-testid="collection-icon"]'),
    ).not.toBeNull();
    expect(getByTestId('collection-icon')).toBeTruthy();
    expect(queryByTestId('document-icon')).toBeNull();
  });

  it('leaves out the image area when a board card has no image', () => {
    const { container } = renderCard({
      imageArea: 'when-set',
      row: { id: 'a', industry: 'software', logo: null, name: 'No logo company' },
      viewType: 'board',
    });

    expect(container.querySelector('.fb-card__image')).toBeNull();
    expect(container.querySelector('[data-view-type="board"]')).not.toBeNull();
  });

  it('draws no image area at all when the view turns images off', () => {
    const { container } = renderCard({ thumbnail: false });

    expect(container.querySelector('.fb-card__image')).toBeNull();
  });

  it("keeps the image after toggling done when the upload's defaultPopulate leaves out its file", async () => {
    const populate: PopulateType = { media: { mimeType: true, url: true } };
    const fetchMock = vi.fn((url: string) =>
      Response.json({
        doc: {
          done: true,
          id: 'a',
          logo: url.includes('populate') ? logo : { alt: 'Lumen logo', id: 1 },
          name: 'Lumen Labs',
        },
      }),
    );

    vi.stubGlobal('fetch', fetchMock);

    function Harness() {
      const [row, setRow] = useState<Record<string, unknown> & { id: number | string }>({
        done: false,
        id: 'a',
        logo,
        name: 'Lumen Labs',
      });

      return (
        <Provider onSave={setRow} populate={populate}>
          <RecordCard
            cardColumns={[]}
            imageArea="always"
            row={row}
            thumbnail={{ field: 'logo', fit: 'cover', upload: false }}
            viewType="gallery"
          />
        </Provider>
      );
    }

    const { container, getByRole } = render(<Harness />);

    act(() => {
      fireEvent.click(getByRole('button', { name: 'Mark complete' }));
    });

    await waitFor(() => expect(getByRole('button', { name: 'Completed' })).toBeTruthy());

    expect(decodeURIComponent(String(fetchMock.mock.calls[0]?.[0]))).toContain(
      'populate[media][url]=true',
    );
    expect(container.querySelector('.fb-card__image img')?.getAttribute('src')).toBe(logo.url);
  });

  it('draws a board card’s facts on one row with no captions, the assignee as an avatar', () => {
    const { container } = renderCard({
      cardColumns: [
        ...cardColumns,
        {
          accessor: 'owner',
          field: { label: 'Owner', name: 'owner', relationTo: 'users', type: 'relationship' },
        },
        { accessor: 'stage', field: { label: 'Stage', name: 'stage', type: 'text' } },
      ] as unknown as Column[],
      imageArea: 'when-set',
      row: {
        id: 'a',
        industry: 'software',
        name: 'Lumen Labs',
        owner: { email: 'ada@example.com', id: 7, name: 'Ada Lovelace' },
        stage: '',
      },
      viewType: 'board',
    });

    const meta = container.querySelector('.fb-card__meta');
    const items = meta?.querySelectorAll(':scope > .fb-card__meta-item');

    expect(container.querySelector('.fb-card__field-label')).toBeNull();
    expect(items).toHaveLength(2);
    expect(items?.[0].querySelector('.fb-card__avatar')?.getAttribute('aria-label')).toBe(
      'Ada Lovelace',
    );
    expect(meta?.querySelector('.fb-card__avatar')?.textContent).toBe('AL');
    expect(meta?.querySelector('.fb-user-avatar--colored')).not.toBeNull();
    expect(items?.[1].querySelector('[data-view-type="board"]')?.textContent).toBe('software');
  });

  it('draws no fact row on a board card whose fields are all empty', () => {
    const { container } = renderCard({
      imageArea: 'when-set',
      row: { id: 'a', industry: null, name: 'Lumen Labs' },
      viewType: 'board',
    });

    expect(container.querySelector('.fb-card__meta')).toBeNull();
  });

  it('labels a board avatar with the users collection title, or the email when it is blank', () => {
    const owner = (user: Record<string, unknown>) =>
      renderCard({
        cardColumns: [
          {
            accessor: 'owner',
            field: { label: 'Owner', name: 'owner', relationTo: 'users', type: 'relationship' },
          },
        ] as unknown as Column[],
        imageArea: 'when-set',
        row: { id: 'a', name: 'Lumen Labs', owner: { email: 'ada@example.com', id: 7, ...user } },
        viewType: 'board',
      }).container.querySelector('.fb-card__avatar');

    const blank = owner({ name: '   ' });

    expect(blank?.getAttribute('title')).toBeNull();
    expect(blank?.getAttribute('aria-label')).toBe('ada@example.com');

    usersTitle = 'fullName';

    expect(owner({ fullName: 'Grace Hopper', name: 'Ada' })?.getAttribute('aria-label')).toBe(
      'Grace Hopper',
    );
  });

  const board = (row: Record<string, unknown>, columns: string[], groupBy?: string) =>
    renderCard(
      {
        cardColumns: columns.map((accessor) => ({
          accessor,
          field: (collectionConfig.fields as { name: string }[]).find(
            ({ name }) => name === accessor,
          ),
        })) as unknown as Column[],
        imageArea: 'when-set',
        row: { id: 'a', name: 'Lumen Labs', ...row },
        viewType: 'board',
      },
      groupBy,
    ).container;

  it('leaves out the field the board groups by, avatar and pill alike', () => {
    const owner = { email: 'ada@example.com', id: 7, name: 'Ada Lovelace' };
    const byStatus = board({ owner, status: 'todo' }, ['owner', 'status'], 'status');

    expect(byStatus.querySelector('[data-field="status"]')).toBeNull();
    expect(byStatus.querySelector('.fb-card__avatar')).not.toBeNull();

    const byOwner = board({ owner, status: 'todo' }, ['owner', 'status'], 'owner');

    expect(byOwner.querySelector('.fb-card__avatar')).toBeNull();
    expect(byOwner.querySelector('[data-field="status"]')).not.toBeNull();
  });

  it('stacks three watchers and counts the rest', () => {
    const watchers = [1, 2, 3, 4, 5].map((id) => ({
      email: `u${id}@example.com`,
      id,
      name: `U ${id}`,
    }));

    const container = board({ watchers }, ['watchers']);

    expect(container.querySelectorAll('.fb-card__avatar')).toHaveLength(3);
    expect(container.querySelector('.fb-card__avatars-more')?.textContent).toBe('+2');
  });

  it('puts people first, then the due date as a range, then the rest', () => {
    const container = board(
      {
        dueDate: '2026-12-11T12:00:00.000Z',
        industry: 'software',
        owner: { email: 'ada@example.com', id: 7, name: 'Ada Lovelace' },
        startDate: '2026-12-07T12:00:00.000Z',
      },
      ['industry', 'startDate', 'dueDate', 'owner'],
    );

    const items = [...container.querySelectorAll('.fb-card__meta-item')];

    expect(items).toHaveLength(3);
    expect(items[0].querySelector('.fb-card__avatar')).not.toBeNull();
    expect(items[1].textContent).toBe('Dec 7 – 11');
    expect(items[2].textContent).toBe('software');
  });

  it('keeps the start date as a plain fact when the due date is empty', () => {
    const container = board({ startDate: '2026-12-07T12:00:00.000Z' }, ['startDate', 'dueDate']);

    const items = [...container.querySelectorAll('.fb-card__meta-item')];

    expect(items).toHaveLength(1);
    expect(items[0].querySelector('.fb-card__date')).toBeNull();
    expect(items[0].textContent).toContain('7');
  });

  it('colors the due date red when overdue, amber today and tomorrow, and mutes it once done', () => {
    const date = (row: Record<string, unknown>) =>
      board(row, ['dueDate']).querySelector('.fb-card__date')?.className;

    expect(date({ dueDate: '2026-12-07T12:00:00.000Z' })).toContain('fb-card__date--overdue');
    expect(date({ dueDate: '2026-12-08T12:00:00.000Z' })).toContain('fb-card__date--soon');
    expect(date({ dueDate: '2026-12-09T12:00:00.000Z' })).toContain('fb-card__date--soon');
    expect(date({ dueDate: '2026-12-11T12:00:00.000Z' })).toContain('fb-card__date--normal');
    expect(date({ done: true, dueDate: '2026-12-07T12:00:00.000Z' })).toContain(
      'fb-card__date--done',
    );
  });

  it('colors a due time that already passed today red, and one later today amber', () => {
    const tone = (dueAt: string) =>
      render(
        <Provider>
          <DueDate field="dueAt" row={{ dueAt, id: 'a', name: 'Lumen Labs' }} />
        </Provider>,
      ).container.querySelector('.fb-card__date');

    expect(tone('2026-12-08T09:00:00.000Z')?.className).toContain('fb-card__date--overdue');
    expect(tone('2026-12-08T18:00:00.000Z')?.className).toContain('fb-card__date--soon');
    expect(tone('2026-12-08T18:00:00.000Z')?.textContent).toBe('Today 6 PM');
  });

  it("builds the docs' 10-line custom card from the exported blocks", () => {
    function DealCard({ row }: BoardCardProps) {
      return (
        <>
          <RecordTitle row={row} />
          <CardField field="industry" row={row} />
          <CardMeta>
            <AssigneeAvatars field="owner" row={row} />
            <DueDate field="dueDate" row={row} />
            <CardField field="stage" label row={row} />
          </CardMeta>
        </>
      );
    }

    const row = {
      dueDate: '2026-12-07T12:00:00.000Z',
      id: 'a',
      industry: 'software',
      name: 'Lumen Labs',
      owner: { email: 'ada@example.com', id: 7, name: 'Ada Lovelace' },
      stage: 'Proposal',
    };

    const { container } = render(
      <Provider>
        <DealCard disabled={false} row={row} />
      </Provider>,
    );

    expect(container.querySelector('.fb-card__title')?.textContent).toBe('Lumen Labs');
    expect(container.querySelector('.fb-done-check')).not.toBeNull();
    expect(container.querySelectorAll('.fb-card__meta > .fb-card__meta-item')).toHaveLength(3);
    expect(container.querySelector('.fb-card__date--overdue')?.textContent).toBe('Yesterday');
    expect(container.querySelector('[data-field="stage"] .fb-card__fact-label')?.textContent).toBe(
      'Stage',
    );
  });

  it('folds a fact into "+1" when another fact widens on its own after the row measured', () => {
    const observed: { callback: ResizeObserverCallback; target: Element }[] = [];
    let setName: (name: string) => void = () => undefined;

    function LateName() {
      const [name, set] = useState('Loading...');

      setName = set;

      return <span>{name}</span>;
    }

    const metaItem = (node: HTMLElement) => node.classList.contains('fb-card__meta-item');
    const itemWidth = (node: HTMLElement) => (node.textContent ?? '').length * 10;

    vi.stubGlobal(
      'ResizeObserver',
      class {
        callback: ResizeObserverCallback;

        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
        }

        disconnect() {
          observed.splice(
            0,
            observed.length,
            ...observed.filter((entry) => entry.callback !== this.callback),
          );
        }

        observe(target: Element) {
          observed.push({ callback: this.callback, target });
        }

        unobserve() {}
      },
    );

    layoutSpies.push(
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return metaItem(this) ? itemWidth(this) : 0;
      }),
      vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        if (!metaItem(this)) return 0;

        const siblings = [...(this.parentElement?.children ?? [])];
        const before = siblings.slice(0, siblings.indexOf(this));

        return before.reduce((left, node) => left + itemWidth(node as HTMLElement) + 8, 0);
      }),
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.classList.contains('fb-card__meta') ? 200 : 0;
      }),
    );

    const { container } = render(
      <CardMeta>
        <LateName />
        <span>$95,000</span>
      </CardMeta>,
    );

    expect(container.querySelector('.fb-card__meta-more')).toBeNull();

    act(() => setName('Kestrel Freight'));

    const item = container.querySelector('.fb-card__meta-item');

    act(() => {
      for (const entry of observed.filter(({ target }) => target === item)) {
        entry.callback([], {} as ResizeObserver);
      }
    });

    expect(container.querySelector('.fb-card__meta-more')?.textContent).toBe('+1');
  });
});
