import { act, fireEvent, render, waitFor } from '@testing-library/react';
import {
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useSyncExternalStore,
} from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const plural: Record<string, string> = { tasks: 'Tasks', notes: 'Notes' };
  const stepNav = { listeners: new Set<() => void>(), nav: [] as unknown[] };

  return {
    panelMode: 'closed',
    query: {} as Record<string, unknown>,
    pathname: '/admin/collections/tasks/board',
    plural,
    push: vi.fn(),
    setPreference: vi.fn(() => Promise.resolve()),
    setStepNav: vi.fn((nav: unknown[]) => {
      stepNav.nav = nav;
      stepNav.listeners.forEach((listener) => listener());
    }),
    stepNav,
    useRecordLinks: vi.fn((_args: { disabled?: boolean }) => undefined),
    smallBreak: false,
    ViewControls: vi.fn(
      (_props: {
        beforeActions?: ReactNode[];
        hasCreatePermission?: boolean;
        listMenuItems?: ReactNode[];
        selection?: ReactNode;
      }) => <div data-testid="view-controls" />,
    ),
  };
});

vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ permissions: { collections: {} } }),
  ChevronIcon: () => null,
  Popup: ({ button, children }: { button: ReactNode; children: ReactNode }) => (
    <div>
      <button type="button">{button}</button>
      {children}
    </div>
  ),
  PopupList: {
    Button: ({
      ariaCurrent,
      children,
      onClick,
    }: {
      ariaCurrent?: 'page';
      children: ReactNode;
      onClick: () => void;
    }) => (
      <button aria-current={ariaCurrent} onClick={onClick} role="menuitem" type="button">
        {children}
      </button>
    ),
    ButtonGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    Divider: () => <hr />,
  },
  useConfig: () => ({
    getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) => ({
      labels: { plural: mocks.plural[collectionSlug], singular: collectionSlug },
      slug: collectionSlug,
    }),
  }),
  usePathname: () => mocks.pathname,
  useListQuery: () => ({ query: mocks.query }),
  usePreferences: () => ({ setPreference: mocks.setPreference }),
  useRouter: () => ({ push: mocks.push }),
  useRouteTransition: () => ({
    isTransitioning: false,
    startRouteTransition: (fn: () => void) => fn(),
  }),
  useStepNav: () => ({
    setStepNav: mocks.setStepNav,
    stepNav: useSyncExternalStore(
      (listener) => {
        mocks.stepNav.listeners.add(listener);

        return () => mocks.stepNav.listeners.delete(listener);
      },
      () => mocks.stepNav.nav,
    ),
  }),
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
  useWindowInfo: () => ({ breakpoints: { s: mocks.smallBreak } }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/controls/ViewControls.client.js', () => ({
  ViewControls: mocks.ViewControls,
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/RecordPanel.client.js', () => ({
  RecordPanel: () => <aside data-testid="record-panel" />,
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  RecordPanelProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useRecordPanel: () => ({ enabled: true, openId: undefined, state: { mode: mocks.panelMode } }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/useRecordLinks.js', () => ({
  useRecordLinks: mocks.useRecordLinks,
}));

const { CollectionViewFrame } =
  await import('../../../../../packages/ui/src/admin/views/CollectionViewFrame.client');

const tabs = [
  { active: false, href: '/admin/collections/tasks', label: 'List', remember: true, slug: 'list' },
  {
    active: true,
    href: '/admin/collections/tasks/board',
    icon: <svg data-testid="board-icon" />,
    label: 'Board',
    remember: true,
    slug: 'board',
  },
  { active: false, href: '/admin/collections/tasks/trash', label: 'Trash', slug: 'trash' },
];

function frame({
  children = <div data-testid="view">body</div>,
  collectionSlug = 'tasks',
  ...props
}: Partial<Parameters<typeof CollectionViewFrame>[0]> = {}) {
  return (
    <CollectionViewFrame
      collectionSlug={collectionSlug}
      createLabel="New task"
      enableColumns
      hasCreateButton={false}
      hasCreatePermission
      hasDeletePermission
      isEmpty={false}
      newDocumentURL={`/admin/collections/${collectionSlug}/create`}
      NoResults={<p>Nothing here</p>}
      tabs={tabs}
      type="board"
      {...props}
    >
      {children}
    </CollectionViewFrame>
  );
}

describe('CollectionViewFrame', () => {
  beforeEach(() => {
    mocks.panelMode = 'closed';
    mocks.query = {};
    mocks.pathname = '/admin/collections/tasks/board';
    mocks.push.mockClear();
    mocks.setPreference.mockClear();
    mocks.setStepNav.mockClear();
    mocks.smallBreak = false;
    mocks.ViewControls.mockClear();
  });

  it('carries only the project search and filters when switching tabs, including a clear', () => {
    mocks.query = {
      search: 'alpha & beta',
      where: { priority: { equals: 'high' } },
      page: 4,
      sort: 'time',
    };

    const props = { createDefaults: { channel: 'studio' }, tabs: tabs.slice(0, 2) };
    const { getByRole, rerender } = render(frame(props));
    const params = () =>
      new URL(getByRole('link', { name: 'List' }).getAttribute('href')!, 'https://example.org')
        .searchParams;

    expect(Object.fromEntries(params())).toEqual({
      viewFilters: '1',
      'where[priority][equals]': 'high',
      search: 'alpha & beta',
    });

    mocks.query = {};
    rerender(frame(props));

    expect(Object.fromEntries(params())).toEqual({ viewFilters: '1' });
  });

  it('opens no records from the trash view', () => {
    render(frame({ viewType: 'trash' }));

    expect(mocks.useRecordLinks).toHaveBeenLastCalledWith(
      expect.objectContaining({ disabled: true }),
    );

    render(frame({ viewType: 'board' }));

    expect(mocks.useRecordLinks).toHaveBeenLastCalledWith(
      expect.objectContaining({ disabled: false }),
    );
  });

  it("renders Payload's list header with the view tabs and no title row of its own", () => {
    const { container, getByRole } = render(frame({ Description: <p>About tasks</p> }));
    const header = container.querySelector('main.collection-list.collection-view--board > header');

    expect(header?.className).toBe('list-header');
    expect(container.querySelector('h1')).toBeNull();
    expect(header?.querySelector('.list-header__title-and-actions')).toBeNull();
    expect(
      header?.querySelector('.list-header__after-header-content .collection-list__sub-header')
        ?.textContent,
    ).toBe('About tasks');

    const nav = getByRole('navigation', { name: 'Collection views' });

    expect(header?.contains(nav)).toBe(true);
    expect(getByRole('link', { name: 'Board' }).getAttribute('aria-current')).toBe('page');
    expect(getByRole('link', { name: 'List' }).getAttribute('aria-current')).toBeNull();
    expect(getByRole('link', { name: 'Trash' }).getAttribute('href')).toBe(
      '/admin/collections/tasks/trash',
    );
  });

  it('puts Bulk upload at the end of the tabs row, and hands the selection to the toolbar', () => {
    const select = <button key="s">Select</button>;
    const { container } = render(
      frame({ Selection: select, TitleActions: [<button key="u">Bulk upload</button>] }),
    );

    const row = container.querySelector(
      '.list-header__after-header-content .collection-view__tabs-row',
    );

    expect([...(row?.children ?? [])].map((node) => node.className)).toEqual([
      'fb-view-tabs',
      'collection-view__tabs-actions',
    ]);
    expect(row?.querySelector('.collection-view__tabs-actions')?.textContent).toBe('Bulk upload');
    expect(mocks.ViewControls.mock.lastCall?.[0].selection).toBe(select);
  });

  it('renders the tabs row for actions alone, with no tabs', () => {
    const { container, queryByRole } = render(
      frame({ tabs: [tabs[1]], TitleActions: [<button key="u">Bulk upload</button>] }),
    );

    expect(queryByRole('navigation')).toBeNull();
    expect(container.querySelector('.collection-view__tabs-actions')?.textContent).toBe(
      'Bulk upload',
    );
  });

  it("keeps Trash's title row, with its actions beside the title", () => {
    const { container } = render(
      frame({
        Selection: <button key="s">Select</button>,
        TitleActions: [<button key="u">Bulk upload</button>],
        type: 'trash',
        viewType: 'trash',
      }),
    );

    expect(container.querySelector('.list-header__title-and-actions h1')?.textContent).toBe(
      'Tasks',
    );
    expect(container.querySelector('.list-header__title-actions')?.textContent).toBe('Bulk upload');
    expect(container.querySelector('.list-header')?.textContent).not.toContain('Select');
    expect(container.querySelector('.collection-view__tabs-actions')).toBeNull();
  });

  it('renders no tab row for a single view', () => {
    const { container, queryByRole } = render(frame({ tabs: [tabs[1]] }));

    expect(queryByRole('navigation')).toBeNull();
    expect(container.querySelector('.list-header__after-header-content')).toBeNull();
  });

  it('remembers a view tab before opening it, but not Trash', async () => {
    const { getByRole } = render(frame());

    fireEvent.click(getByRole('link', { name: 'List' }));

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/admin/collections/tasks'));

    expect(mocks.setPreference).toHaveBeenCalledWith('frogbot:collection-view:tasks', {
      view: 'list',
    });

    mocks.setPreference.mockClear();
    fireEvent.click(getByRole('link', { name: 'Trash' }));

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/admin/collections/tasks/trash'));

    expect(mocks.setPreference).not.toHaveBeenCalled();
  });

  it("puts the view's actions at the end of the toolbar's menu, not on its tab", () => {
    const { container, queryByRole } = render(
      frame({
        listMenuItems: [<button key="export">Export</button>],
        viewMenuItems: [<button key="reset">Reset to default</button>],
      }),
    );

    const menu = render(<>{mocks.ViewControls.mock.lastCall?.[0].listMenuItems}</>).container;

    expect([...menu.children].map((item) => item.tagName + ':' + item.textContent)).toEqual([
      'BUTTON:Export',
      'HR:',
      'BUTTON:Reset to default',
    ]);
    expect(queryByRole('button', { name: 'View menu' })).toBeNull();
    expect(container.querySelector('nav')?.textContent).not.toContain('Reset to default');
  });

  it('gives the toolbar no divider when the view has only its own actions', () => {
    render(frame({ viewMenuItems: [<button key="reset">Reset to default</button>] }));

    const menu = render(<>{mocks.ViewControls.mock.lastCall?.[0].listMenuItems}</>).container;

    expect(menu.innerHTML).toBe('<button>Reset to default</button>');
  });

  it('turns the tabs into one menu of views alone below the small breakpoint', () => {
    mocks.smallBreak = true;

    const { getAllByRole, queryByRole } = render(
      frame({ viewMenuItems: [<button key="reset">Reset to default</button>] }),
    );

    expect(queryByRole('link', { name: 'Board' })).toBeNull();
    expect(getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'List',
      'Board',
      'Trash',
    ]);
    expect(getAllByRole('menuitem')[1]?.getAttribute('aria-current')).toBe('page');
  });

  it('sets the title as the one step-nav item, again on a new collection', () => {
    const { rerender } = render(frame());
    const item = () =>
      mocks.setStepNav.mock.lastCall?.[0][0] as {
        label: ReactElement<{ children: string; className: string }>;
        url?: string;
      };

    expect(mocks.setStepNav.mock.lastCall?.[0]).toHaveLength(1);
    expect(item().url).toBeUndefined();
    expect(isValidElement(item().label)).toBe(true);
    expect(item().label.type).toBe('h1');
    expect(item().label.props).toEqual({
      children: 'Tasks',
      className: 'list-header__title fb-view-title',
    });

    mocks.pathname = '/admin/collections/notes/board';
    rerender(frame({ collectionSlug: 'notes' }));

    expect(item().label.props.children).toBe('Notes');

    rerender(frame({ collectionSlug: 'notes', title: 'My notes' }));

    expect(item().label.props.children).toBe('My notes');
  });

  it('lets a view that sets its own step nav keep it', () => {
    function OwnTrail() {
      useEffect(() => {
        mocks.setStepNav([{ label: 'Roadmap' }]);
      }, []);

      return null;
    }

    render(frame({ children: <OwnTrail /> }));

    expect(mocks.setStepNav).toHaveBeenLastCalledWith([{ label: 'Roadmap' }]);
  });

  it("keeps the view's own breadcrumb over an open record's, and after it closes", () => {
    function OwnTrail() {
      useEffect(() => {
        mocks.setStepNav([{ label: 'Roadmap' }]);
      }, []);

      return null;
    }

    const { rerender } = render(frame({ children: <OwnTrail /> }));

    mocks.panelMode = 'open';
    rerender(frame({ children: <OwnTrail /> }));

    act(() =>
      mocks.setStepNav([{ label: 'Tasks', url: '/admin/collections/tasks' }, { label: 'Spec' }]),
    );

    expect(mocks.setStepNav).toHaveBeenLastCalledWith([{ label: 'Roadmap' }]);

    mocks.panelMode = 'closed';
    rerender(frame({ children: <OwnTrail /> }));

    expect(mocks.setStepNav).toHaveBeenLastCalledWith([{ label: 'Roadmap' }]);
  });

  it('keeps the title when the page opens with a record', () => {
    mocks.panelMode = 'open';
    render(frame());

    act(() => mocks.setStepNav([{ label: 'Spec' }]));

    const item = mocks.setStepNav.mock.lastCall?.[0][0] as {
      label: ReactElement<{ children: string }>;
    };

    expect(item.label.props.children).toBe('Tasks');
  });

  it("puts back the new page's title, not the old one, when a record closes after a route change", () => {
    const { rerender } = render(frame());

    mocks.panelMode = 'open';
    rerender(frame());
    act(() => mocks.setStepNav([{ label: 'Spec' }]));

    mocks.pathname = '/admin/collections/notes/board';
    rerender(frame({ collectionSlug: 'notes' }));
    act(() => mocks.setStepNav([{ label: 'Note' }]));

    mocks.panelMode = 'closed';
    rerender(frame({ collectionSlug: 'notes' }));

    const item = mocks.setStepNav.mock.lastCall?.[0][0] as {
      label: ReactElement<{ children: string }>;
    };

    expect(item.label.props.children).toBe('Notes');
  });

  it('keeps the collection and Trash breadcrumb on the trash view', () => {
    render(frame({ type: 'trash', viewType: 'trash' }));

    expect(mocks.setStepNav).toHaveBeenLastCalledWith([
      { label: 'Tasks', url: '/admin/collections/tasks' },
      { label: 'general:trash' },
    ]);
  });

  it('passes the toolbar to the view controls, and hides Create New behind a CreateButton', () => {
    const toolbar = [<button key="t">Tool</button>];
    const { container } = render(frame({ hasCreateButton: true, Toolbar: toolbar }));
    const props = mocks.ViewControls.mock.lastCall?.[0];

    expect(props?.beforeActions).toBe(toolbar);
    expect(props?.hasCreatePermission).toBe(false);
    expect(container.querySelector('.collection-view__toolbar')).toBeNull();
  });

  it('replaces the view with its empty state', () => {
    const { getByText, queryByTestId } = render(frame({ isEmpty: true }));

    expect(getByText('Nothing here')).toBeTruthy();
    expect(queryByTestId('view')).toBeNull();
  });

  it('places the slots around the view in the same order on every view', () => {
    const { container } = render(
      frame({
        AfterList: <i>after-view</i>,
        AfterListTable: <i>after-table</i>,
        BeforeList: <i>before-view</i>,
        BeforeListTable: <i>before-table</i>,
        Footer: <i>footer</i>,
      }),
    );

    expect(
      [...container.querySelectorAll('main > *')].map((node) => node.className || node.textContent),
    ).toEqual([
      'before-view',
      'list-header',
      '',
      'before-table',
      'collection-view__view',
      'after-table',
      'after-view',
      'footer',
    ]);
  });
});
