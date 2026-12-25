import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  data: { docs: [] as Record<string, unknown>[] },
  hasActiveFilters: false,
  isGroupingBy: false,
  query: {} as Record<string, unknown>,
  refineListData: vi.fn(),
}));

const { panelEvents, reset, setPreference, toast } = vi.hoisted(() => ({
  panelEvents: { handlers: [] as ((event: unknown) => void)[], refresh: vi.fn() },
  reset: vi.fn(),
  setPreference: vi.fn(),
  toast: { info: vi.fn() },
}));

vi.mock('@payloadcms/ui', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;

  return {
    Button: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => (
      <button onClick={onClick} type="button">
        {children}
      </button>
    ),
    ListSelection: () => null,
    PageControls: () => null,
    RelationshipProvider: Pass,
    SelectionProvider: Pass,
    TableColumnsProvider: Pass,
    useAuth: () => ({ permissions: {} }),
    useConfig: () => ({
      config: { routes: { api: '/api' } },
      getEntityConfig: () => ({
        admin: { custom: { frogbot: { useAsDone: 'completed' } } },
        fields: [],
        labels: { plural: 'Tasks', singular: 'Task' },
        slug: 'tasks',
      }),
    }),
    useListDrawerContext: () => ({ isInDrawer: false }),
    useListQuery: () => state,
    useModal: () => ({ oneModalIsOpen: false }),
    usePathname: () => '/admin/collections/tasks',
    toast,
    usePreferences: () => ({ setPreference, syncPreference: () => undefined }),
    useRouter: () => ({ refresh: panelEvents.refresh }),
    useSearchParams: () => new URLSearchParams(window.location.search),
    useRouteTransition: () => ({ isTransitioning: false }),
    useSelection: () => ({ count: 0, toggleAll: () => undefined }),
    useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k } }),
    useWindowInfo: () => ({ breakpoints: { s: false } }),
  };
});

vi.mock('../../../../../packages/ui/src/admin/fields/RelationshipCell/provider.client.js', () => ({
  RelationshipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('../../../../../packages/ui/src/admin/views/CollectionViewFrame.client.js', () => ({
  CollectionViewFrame: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  useRecordPanel: () => ({ openId: '7' }),
  useRecordPanelEvents: (handler: (event: unknown) => void) => {
    panelEvents.handlers.push(handler);
  },
}));

vi.mock('../../../../../packages/ui/src/admin/views/ResetViewMenuItem.client.js', () => ({
  useResetView: () => reset,
}));

vi.mock('../../../../../packages/ui/src/fields/AI/bulk.js', () => ({ aiBulkMenuFields: () => [] }));

vi.mock('../../../../../packages/ui/src/fields/AI/ListMenuItem.client.js', () => ({
  AIFieldListMenuItem: () => null,
}));

vi.mock('../../../../../packages/ui/src/admin/views/List/DefaultListView.client.js', () => ({
  DefaultListView: () => null,
}));

const { ListFrameClient } =
  await import('../../../../../packages/ui/src/admin/views/List/ListFrame.client.js');

const table = (ids: string[]) => (
  <div className="table">
    <table>
      <tbody>
        {ids.map((id) => (
          <tr data-id={id} key={id}>
            <td>{id}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const frame = (Table: ReactNode, doneIds: string[], groupedData?: unknown) => ({
  createLabel: 'New task',
  doneIds,
  hasCreateButton: false,
  isEmpty: false,
  listProps: {
    collectionSlug: 'tasks',
    groupedData,
    hasCreatePermission: true,
    Table,
    viewType: 'list',
  } as never,
  newDocumentURL: '/x',
  NoResults: null,
  tabs: [],
});

const orderable = (ids: string[]) => (
  <div className="table">
    <table>
      <tbody>
        {ids.map((id) => (
          <tr key={id}>
            <td>
              <span data-row-id={id} hidden />
              {id}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const rowFor = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll('tbody tr')].find((row) => row.textContent === label);

describe('ListFrameClient done rows', () => {
  it('marks the row open in the record panel as selected', () => {
    state.data = { docs: [{ id: '6' }, { id: '7' }] };
    state.isGroupingBy = false;
    const { container } = render(<ListFrameClient {...frame(table(['6', '7']), [])} />);

    expect(container.querySelector('tr[data-id="7"]')?.hasAttribute('data-selected')).toBe(true);
    expect(container.querySelector('tr[data-id="6"]')?.hasAttribute('data-selected')).toBe(false);
  });

  it('marks a done row in an ungrouped list', () => {
    state.data = { docs: [{ id: 'a' }, { id: 'b' }] };
    state.isGroupingBy = false;
    const { container } = render(<ListFrameClient {...frame(table(['a', 'b']), ['a'])} />);

    expect(container.querySelector('tr[data-id="a"]')?.hasAttribute('data-done')).toBe(true);
    expect(container.querySelector('tr[data-id="b"]')?.hasAttribute('data-done')).toBe(false);
  });

  it('marks a done row in a list grouped by a field', () => {
    state.data = { docs: [{}, {}] };
    state.isGroupingBy = true;
    const groups = [
      { data: { docs: [{ id: 'a' }] }, heading: 'Open', value: 'open' },
      { data: { docs: [{ id: 'b' }] }, heading: 'Won', value: 'won' },
    ];

    const { container } = render(
      <ListFrameClient {...frame([table(['a']), table(['b'])], ['a'], groups)} />,
    );

    expect(container.querySelector('tr[data-id="a"]')?.hasAttribute('data-done')).toBe(true);
    expect(container.querySelector('tr[data-id="b"]')?.hasAttribute('data-done')).toBe(false);
  });

  it('matches orderable rows, which have no data-id, by the row id in their cells', () => {
    state.data = { docs: [{ id: 'a' }, { id: 'b' }] };
    state.isGroupingBy = false;
    const { container } = render(<ListFrameClient {...frame(orderable(['a', 'b']), ['b'])} />);

    expect(rowFor(container, 'a')?.hasAttribute('data-done')).toBe(false);
    expect(rowFor(container, 'b')?.hasAttribute('data-done')).toBe(true);
  });

  it('keeps the done mark on its record after a drag reorders the rows before the list refetches', () => {
    state.data = { docs: [{ id: 'a' }, { id: 'b' }] };
    state.isGroupingBy = false;
    const { container } = render(<ListFrameClient {...frame(orderable(['b', 'a']), ['a'])} />);

    expect(rowFor(container, 'a')?.hasAttribute('data-done')).toBe(true);
    expect(rowFor(container, 'b')?.hasAttribute('data-done')).toBe(false);
  });

  it('marks rows the table adds after the frame rendered', async () => {
    state.data = { docs: [{ id: 'a' }] };
    state.isGroupingBy = false;
    const { container } = render(<ListFrameClient {...frame(orderable(['b']), ['a'])} />);
    const tbody = container.querySelector('tbody');
    const row = document.createElement('tr');
    row.innerHTML = '<td><span data-row-id="a" hidden></span>a</td>';
    tbody?.append(row);

    await waitFor(() => expect(row.hasAttribute('data-done')).toBe(true));
  });
});

describe('ListFrameClient dropped filter', () => {
  it('announces a saved filter that no longer applies and deletes only its filter from storage', async () => {
    state.data = { docs: [] };
    state.isGroupingBy = false;

    render(<ListFrameClient {...frame(table([]), [])} droppedFilter="Nope" viewSlug="list" />);

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));

    expect(toast.info).toHaveBeenCalledWith(
      'Your saved filter on "Nope" no longer applies and was cleared.',
      expect.anything(),
    );
    expect(setPreference).toHaveBeenCalledTimes(1);

    const [key, update] = setPreference.mock.calls[0] as [
      string,
      (current: Record<string, unknown> | null) => Record<string, unknown>,
    ];

    expect(key).toBe('collection-tasks-view-list');
    expect(update({ sort: 'title', where: { nope: { equals: '1' } } })).toEqual({ sort: 'title' });
    expect(update(null)).toEqual({});
  });
});

describe('ListFrameClient states', () => {
  it('says "Clear search and filters" when clearing the search also clears filters', () => {
    state.data = { docs: [] };
    state.isGroupingBy = false;
    state.query = { search: 'zzzq', where: { status: { equals: 'done' } } };
    state.hasActiveFilters = true;

    render(
      <ListFrameClient
        {...frame(table([]), [])}
        empty={{ reason: 'search', search: 'zzzq' }}
        viewSlug="list"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));

    expect(state.refineListData).toHaveBeenCalledWith({ where: {} });

    state.query = {};
    state.hasActiveFilters = false;
  });

  it('clears a render error on Reset view, so the table shows once it renders again', () => {
    state.data = { docs: [{ id: 'a' }] };
    state.isGroupingBy = false;
    let broken = true;

    const Rows = () => {
      if (broken) throw new Error('bad cell');

      return <div data-testid="rows">rows</div>;
    };

    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { rerender } = render(<ListFrameClient {...frame(<Rows />, [])} viewSlug="list" />);

    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reset view' }));

    expect(reset).toHaveBeenCalled();

    rerender(<ListFrameClient {...frame(<Rows />, [])} viewSlug="list" />);

    expect(screen.queryByTestId('rows')).not.toBeNull();
  });
});

describe('ListFrameClient panel saves', () => {
  it.each([true, false])('refreshes the list after a panel save when live is %s', async (live) => {
    panelEvents.handlers.length = 0;
    panelEvents.refresh.mockClear();

    render(<ListFrameClient {...frame(table(['1']), [])} live={live} />);

    act(() => {
      for (const handler of panelEvents.handlers) {
        handler({ doc: { id: 1 }, operation: 'update', type: 'saved' });
      }
    });

    await waitFor(() => expect(panelEvents.refresh).toHaveBeenCalledTimes(1));
  });
});
