import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense, use, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { GroupRowsProvider } from '../../../../../packages/ui/src/admin/views/List/GroupRows.client.js';
import {
  GroupSection,
  type GroupSectionProps,
} from '../../../../../packages/ui/src/admin/views/List/GroupSection.client.js';
import { InlineAddRows } from '../../../../../packages/ui/src/admin/views/List/InlineAdd.client.js';
import { emitPreferencesReset } from '../../../../../packages/ui/src/admin/views/preferences.js';
import {
  LIVE_REFRESH_INTERVAL,
  useLiveRefresh,
} from '../../../../../packages/ui/src/admin/views/records/useLiveRefresh.js';

const selection = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));

vi.mock('@payloadcms/ui', () => {
  const Section = Object.assign(
    ({ children }: { children?: ReactNode }) => <section>{children}</section>,
    {
      Content: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
      Header: ({ children }: { children?: ReactNode }) => <header>{children}</header>,
    },
  );

  return {
    Button: ({ children, ...props }: { children?: ReactNode }) => (
      <button type="button" {...props}>
        {children}
      </button>
    ),
    ChevronIcon: () => null,
    GroupByPageControls: () => null,
    SelectionProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
    TableSection: Section,
    useConfig: () => ({
      config: { admin: {}, routes: { api: '/api' } },
      getEntityConfig: () => ({
        fields: [
          {
            name: 'priority',
            label: 'Priority',
            options: [{ label: 'High', value: 'high' }],
            required: true,
            type: 'select',
          },
        ],
        labels: { singular: 'Task' },
        slug: 'tasks',
        trash: true,
      }),
    }),
    useDocumentDrawer: () => [() => null, null, { closeDrawer: vi.fn(), openDrawer: vi.fn() }],
    useListQuery: () => ({ refineListData: vi.fn() }),
    useLocale: () => ({ code: 'en' }),
    usePreferences: () => ({ setPreference: vi.fn() }),
    useRouter: () => ({ refresh: replace, replace }),
    useSearchParams: () => new URLSearchParams(window.location.search),
    useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
  };
});

vi.mock(
  '../../../../../packages/ui/src/admin/views/List/selection/ListSelection.client.js',
  () => ({
    ListSelection: (props: Record<string, unknown>) => {
      selection.props.push(props);

      return null;
    },
  }),
);

vi.mock('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js', () => ({
  useRecordPanel: () => ({ create: vi.fn() }),
}));

const replace = vi.hoisted(() => vi.fn());
const undoRemove = vi.hoisted(() => vi.fn((_: unknown) => ({})));

vi.mock('../../../../../packages/ui/src/admin/views/undo/useUndoableChange.js', () => ({
  useUndoableChange: () => ({ offer: vi.fn(), remove: undoRemove }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/recordLabels.js', () => ({
  useRecordLabels: () => () => ({ plural: 'tasks', singular: 'task' }),
}));

const setup = { data: { status: 'todo' }, form: false, pickers: [], titlePath: 'title' };

const props: Omit<GroupSectionProps, 'count'> = {
  access: { hasDeletePermission: true, hasTrashPermission: false, mode: 'permanent' },
  canCreate: true,
  collapsed: false,
  collectionSlug: 'tasks',
  groupKey: 'todo',
  inlineAdd: setup,
  label: 'To do',
  preferenceKey: 'k',
  prefill: { status: 'todo' },
  step: 50,
  tableId: 't',
  value: 'todo',
  viewType: 'list',
  where: {},
};

const table = (
  <div className="table">
    <table>
      <thead>
        <tr>
          <th id="heading-title">Title</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>First</td>
        </tr>
      </tbody>
    </table>
  </div>
);

it('opens a collapsed group when its view is reset, also when the server never saw it collapsed', () => {
  render(
    <GroupSection {...props} count={1}>
      {table}
    </GroupSection>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Collapse To do' }));
  act(() => emitPreferencesReset(['another-view']));

  expect(screen.queryByText('First')).toBeNull();

  act(() => emitPreferencesReset(['k']));

  expect(screen.getByText('First')).toBeTruthy();
});

describe('empty group add row', () => {
  it('keeps the caret in the add row after the first record lands in the group', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ doc: { id: 1 } }), { status: 201 })),
      ),
    );

    const view = render(<GroupSection {...props} count={0} />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: 'First' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(fetch).toHaveBeenCalled());

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Sec' } });

    await act(async () => {
      view.rerender(
        <GroupSection {...props} count={1}>
          {table}
        </GroupSection>,
      );

      await Promise.resolve();
    });

    const next = screen.queryByRole<HTMLInputElement>('textbox');

    expect(next).not.toBeNull();
    expect(next?.value).toBe('Sec');
  });

  it('saves a pick, and asks again for the next record once the group has a table', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ doc: { id: 1 } }), { status: 201 })),
      ),
    );

    const asking = { ...props, inlineAdd: { ...setup, pickers: ['priority'] } };
    const view = render(<GroupSection {...asking} count={0} />);

    fireEvent.click(screen.getByRole('button', { name: 'Choose priority' }));
    fireEvent.click(screen.getByRole('option', { name: 'High' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'First' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    await waitFor(() => expect(fetch).toHaveBeenCalled());

    expect(JSON.parse(String(vi.mocked(fetch).mock.lastCall?.[1]?.body))).toEqual({
      priority: 'high',
      status: 'todo',
      title: 'First',
    });

    await act(async () => {
      view.rerender(
        <GroupSection {...asking} count={1}>
          {table}
        </GroupSection>,
      );

      await Promise.resolve();
    });

    expect(screen.getByRole('button', { name: 'Choose priority' })).toBeTruthy();
  });
});

describe('a group whose rows load later', () => {
  it('keeps the height of its rows and its true count, with the add row at the end', () => {
    const { container } = render(
      <GroupSection {...props} count={120}>
        {table}
      </GroupSection>,
    );

    const content = container.querySelector<HTMLElement>('[data-rows-pending]')!;

    expect(content.getAttribute('aria-busy')).toBe('true');
    expect(content.style.getPropertyValue('--fb-group-rows')).toBe('50');
    expect(screen.getByRole('heading').textContent).toBe('To do120');
    expect(screen.queryByRole('button', { name: 'Load 50 more · 70 left' })).not.toBeNull();
  });
});

describe('a group the server rendered collapsed, once opened', () => {
  const open = (away?: boolean) => {
    const groups = away === undefined ? {} : { todo: { away, rows: { Table: table } } };

    const { container } = render(
      <GroupRowsProvider value={{ groups, render: undefined, setNear: vi.fn() } as never}>
        <GroupSection {...props} collapsed count={5} />
      </GroupRowsProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Expand To do' }));

    return container;
  };

  it('shows skeleton rows while its rows load', async () => {
    const container = open();

    await waitFor(() => expect(container.querySelector('.fb-list-skeleton')).not.toBeNull());
  });

  it('keeps its rows when they scroll away, as it has no empty table to hold their height', () => {
    open(true);

    expect(screen.getByText('First')).toBeTruthy();
  });
});

describe('Esc with a required picker still empty', () => {
  it('keeps the typed title instead of dropping it', () => {
    vi.stubGlobal('fetch', vi.fn());

    const container = document.createElement('div');

    container.innerHTML =
      '<div class="table"><table><thead><tr><th id="heading-title">Title</th></tr></thead><tbody><tr><td>A</td></tr></tbody></table></div>';

    document.body.append(container);

    render(
      <InlineAddRows
        collectionSlug="activities"
        containerRef={{ current: container }}
        deleteMode="permanent"
        setup={{ data: {}, form: false, pickers: ['start'], titlePath: 'title' }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Add/ }));

    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: 'Kickoff' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole<HTMLInputElement>('textbox')?.value).toBe('Kickoff');
  });
});

describe("a group's selection", () => {
  it('passes a denied trash permission on, so bulk Delete never defaults to Trash', () => {
    selection.props = [];

    render(
      <GroupSection {...props} count={1} data={{ docs: [{ id: 1 }] } as never}>
        {table}
      </GroupSection>,
    );

    expect(selection.props.at(-1)).toMatchObject({
      hasDeletePermission: true,
      hasTrashPermission: false,
    });
  });
});

describe('an inline add and the live update it causes', () => {
  it('refreshes the page one at a time', async () => {
    replace.mockClear();

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ doc: { id: 1 } }), { status: 201 })),
      ),
    );

    let land = () => {};

    let show: (rows: Promise<void>) => void = () => {};

    const first = Promise.resolve();

    function Rows() {
      const [rows, setRows] = useState(first);

      show = setRows;
      use(rows);

      return null;
    }

    replace.mockImplementationOnce(() =>
      show(
        new Promise((resolve) => {
          land = resolve;
        }),
      ),
    );

    let live = () => {};

    function Live() {
      live = useLiveRefresh();

      return null;
    }

    await act(async () => {
      render(
        <>
          <Suspense>
            <Rows />
          </Suspense>
          <Live />
          <GroupSection {...props} count={0} />
        </>,
      );

      await first;
    });

    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: 'First' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));

    vi.useFakeTimers();

    act(() => {
      live();
      vi.advanceTimersByTime(LIVE_REFRESH_INTERVAL);
    });

    vi.useRealTimers();

    expect(replace).toHaveBeenCalledTimes(1);

    act(() => land());
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(2));
  });
});

describe('Undo of an inline add', () => {
  it.each([
    { mode: 'permanent' as const, trash: false },
    { mode: 'trash' as const, trash: true },
  ])('removes the record the way the user may delete it ($mode)', async ({ mode, trash }) => {
    undoRemove.mockClear();

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ doc: { id: 1 } }), { status: 201 })),
      ),
    );

    render(
      <GroupSection
        {...props}
        access={{ hasDeletePermission: true, hasTrashPermission: mode === 'trash', mode }}
        count={0}
      />,
    );

    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: 'First' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(undoRemove).toHaveBeenCalled());

    expect(undoRemove.mock.lastCall?.[0]).toMatchObject({ trash });
  });

  it('offers no Undo when the user may neither trash nor delete the record', async () => {
    undoRemove.mockClear();
    replace.mockClear();

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ doc: { id: 1 } }), { status: 201 })),
      ),
    );

    render(
      <GroupSection
        {...props}
        access={{ hasDeletePermission: false, hasTrashPermission: false }}
        count={0}
      />,
    );

    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: 'First' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(replace).toHaveBeenCalled());

    expect(undoRemove).not.toHaveBeenCalled();
  });
});
