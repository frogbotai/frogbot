import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  FilterBuilder: vi.fn(() => null),
  ListControls: vi.fn(),
  MobileViewControls: vi.fn(({ toolbar }: { toolbar?: React.ReactNode }) => (
    <div data-testid="phone-toolbar">{toolbar}</div>
  )),
  query: {} as Record<string, unknown>,
  SortBuilder: vi.fn(() => null),
  smallBreak: false,
  width: 1200,
}));

vi.mock('@payloadcms/ui', async () => {
  const { createElement, useState } = await import('react');

  return {
    AnimateHeight: ({ children, height }: { children: React.ReactNode; height: number | string }) =>
      createElement('div', { 'data-height': height, 'data-testid': 'sort-height' }, children),
    ListControls: (props: Record<string, unknown>) => {
      mocks.ListControls(props);
      const [open, setOpen] = useState(false);

      return createElement(
        'div',
        null,
        createElement(
          'button',
          {
            'aria-expanded': open,
            id: 'toggle-list-sort',
            onClick: () => setOpen(!open),
            type: 'button',
          },
          createElement('span', { className: 'btn__label' }, 'Sort'),
        ),
        createElement(
          'div',
          { className: 'list-controls__actions', 'data-testid': 'actions' },
          props.layoutToggle as React.ReactNode,
        ),
      );
    },
    useListQuery: () => ({ query: mocks.query, refineListData: vi.fn() }),
    useTranslation: () => ({
      i18n: { language: 'en', t: (key: string) => key },
      t: (key: string) => key,
    }),
    useWindowInfo: () => ({ breakpoints: { s: mocks.smallBreak } }),
  };
});

vi.mock('../../../../../packages/ui/src/admin/views/controls/FilterBuilder.client.js', () => ({
  FilterBuilder: mocks.FilterBuilder,
  useFilterFields: () => [],
}));

vi.mock('../../../../../packages/ui/src/admin/views/controls/DisplayControl.client.js', () => ({
  DisplayControl: () => <button type="button">Display</button>,
}));

vi.mock('../../../../../packages/ui/src/admin/views/controls/MobileViewControls.client.js', () => ({
  MobileViewControls: mocks.MobileViewControls,
}));

vi.mock('../../../../../packages/ui/src/admin/views/controls/SortBuilder.client.js', () => ({
  SortBuilder: mocks.SortBuilder,
}));

const { ViewControls } =
  await import('../../../../../packages/ui/src/admin/views/controls/ViewControls.client.js');

const collectionConfig = {
  admin: {},
  fields: [{ name: 'title', label: 'Title', type: 'text' }],
  slug: 'posts',
};

const renderControls = (props: Record<string, unknown> = {}) =>
  render(
    <ViewControls collectionConfig={collectionConfig as never} collectionSlug="posts" {...props} />,
  );

Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
  configurable: true,
  get: () => mocks.width,
});

vi.stubGlobal(
  'ResizeObserver',
  class {
    disconnect() {}
    observe() {}
  },
);

beforeEach(() => {
  mocks.width = 1200;
  mocks.MobileViewControls.mockClear();
  mocks.FilterBuilder.mockClear();
  mocks.ListControls.mockClear();
  mocks.query = {};
  mocks.SortBuilder.mockClear();
  mocks.smallBreak = false;
});

describe('ViewControls', () => {
  it("passes every prop but the manual sort field to Payload's list controls", () => {
    renderControls({ enableSort: true, manualSortField: '_order_by_stage' });

    expect(mocks.ListControls).toHaveBeenCalledWith(
      expect.objectContaining({ collectionSlug: 'posts', enableSort: true }),
    );
    expect(mocks.ListControls.mock.calls[0][0]).not.toHaveProperty('manualSortField');
  });

  it('renders no sort builder unless sort is enabled', () => {
    renderControls();

    expect(screen.queryByTestId('sort-height')).toBeNull();
    expect(mocks.SortBuilder).not.toHaveBeenCalled();
  });

  it("opens the sort builder when Payload's Sort button expands", async () => {
    renderControls({ enableSort: true, manualSortField: '_order_by_stage' });

    expect(screen.getByTestId('sort-height').dataset.height).toBe('0');
    expect(mocks.SortBuilder).toHaveBeenCalledWith(
      expect.objectContaining({ collectionSlug: 'posts', manualField: '_order_by_stage' }),
      undefined,
    );

    fireEvent.click(document.getElementById('toggle-list-sort')!);

    await waitFor(() => expect(screen.getByTestId('sort-height').dataset.height).toBe('auto'));
  });

  it('names a sort field that sits inside a row', () => {
    mocks.query = { sort: 'due' };

    renderControls({
      collectionConfig: {
        ...collectionConfig,
        fields: [{ type: 'row', fields: [{ name: 'due', label: 'Due date', type: 'date' }] }],
      },
      enableSort: true,
    });

    expect(screen.getByText('Sort').dataset.value).toBe('Due date');
  });

  it('names the relationship a sort goes through', () => {
    const customer = {
      name: 'customer',
      label: 'Customer',
      relationTo: 'customers',
      type: 'relationship',
    };

    mocks.query = { sort: '-customer.name' };

    renderControls({
      collectionConfig: { ...collectionConfig, fields: [customer] },
      enableSort: true,
    });

    expect(screen.getByText('Sort').dataset.value).toBe('Customer');
  });

  it("puts the view's toolbar and the Display menu in Payload's controls row, and leaves out Payload's Columns", () => {
    renderControls({ beforeActions: [<button key="t">Tool</button>], enableColumns: true });

    const tool = screen.getByRole('button', { name: 'Tool' });

    expect(tool.closest('.view-controls__toolbar')?.parentElement).toBe(
      screen.getByTestId('actions'),
    );
    expect(screen.getByRole('button', { name: 'Display' })).not.toBeNull();
    expect(mocks.ListControls.mock.lastCall![0]).toMatchObject({
      beforeActions: undefined,
      enableColumns: false,
    });
    expect(mocks.MobileViewControls).not.toHaveBeenCalled();
  });

  it('switches to the phone toolbar below 640px', () => {
    mocks.width = 600;
    renderControls({ beforeActions: [<button key="t">Tool</button>] });

    expect(screen.getByTestId('phone-toolbar').textContent).toBe('Tool');
    expect(screen.queryByTestId('actions')).toBeNull();
  });

  it("opens FrogBot's filter builder from Payload's Filters button", async () => {
    renderControls({ enableSort: true });

    const controls = () =>
      mocks.ListControls.mock.lastCall![0] as { isWhereOpen: boolean; onWhereToggle: () => void };

    expect(controls()).toMatchObject({ isWhereOpen: false, wherePanelID: 'list-controls-where' });
    expect(mocks.FilterBuilder).not.toHaveBeenCalled();

    act(() => controls().onWhereToggle());

    await waitFor(() => expect(controls().isWhereOpen).toBe(true));

    expect(document.getElementById('list-controls-where')).not.toBeNull();
    expect(mocks.FilterBuilder).toHaveBeenCalledWith(
      expect.objectContaining({ collectionSlug: 'posts' }),
      undefined,
    );
  });
});
