import { act, cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: number; title: string; updatedAt: string };

type Change = { id: number; operation?: 'create' | 'delete' | 'update'; updatedAt?: string };

const { panel, refresh, state, versions } = vi.hoisted(() => ({
  panel: { hear: undefined as ((event: unknown) => void) | undefined },
  refresh: vi.fn(),
  state: {
    data: undefined as Record<string, unknown> | undefined,
    isGroupingBy: false,
    query: { sort: '-title' },
  },
  versions: [] as (string | undefined)[],
}));

vi.mock('@payloadcms/ui', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;

  return {
    PageControls: () => null,
    SelectionProvider: Pass,
    TableColumnsProvider: Pass,
    useAuth: () => ({ permissions: {} }),
    useConfig: () => ({
      config: { routes: { api: '/api' } },
      getEntityConfig: () => ({
        admin: { custom: { frogbot: { live: true } } },
        fields: [],
        labels: { plural: 'Tasks', singular: 'Task' },
        slug: 'tasks',
      }),
    }),
    useListDrawerContext: () => ({ isInDrawer: false }),
    useListQuery: () => state,
    useLocale: () => undefined,
    usePreferences: () => ({ setPreference: () => undefined }),
    useRouter: () => ({ refresh }),
    useSearchParams: () => new URLSearchParams(window.location.search),
    useRouteTransition: () => ({ isTransitioning: false }),
    useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
  };
});

vi.mock('../../../../../packages/ui/src/admin/fields/RelationshipCell/provider.client.js', () => ({
  RelationshipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('../../../../../packages/ui/src/admin/views/CollectionViewFrame.client.js', () => ({
  CollectionViewFrame: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('../../../../../packages/ui/src/admin/views/List/BulkSelection.client.js', () => ({
  BulkSelection: () => null,
  SelectionAnnouncer: () => null,
}));

vi.mock('../../../../../packages/ui/src/admin/views/List/RecordRows.client.js', () => ({
  RecordRows: ({ footer }: { footer: (ref: object) => ReactNode }) => <>{footer({})}</>,
}));

vi.mock('../../../../../packages/ui/src/admin/views/List/summary/ListSummary.client.js', () => ({
  ListSummary: ({ version }: { version?: string }) => {
    versions.push(version);

    return null;
  },
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js', () => ({
  useRecordPanel: () => ({}),
  useRecordPanelEvents: (listener: (event: unknown) => void) => {
    panel.hear = listener;
  },
}));

vi.mock('../../../../../packages/ui/src/admin/views/ResetViewMenuItem.client.js', () => ({
  useResetView: () => () => undefined,
}));

const { ListFrameClient } =
  await import('../../../../../packages/ui/src/admin/views/List/ListFrame.client.js');

class FakeEventSource {
  static all: FakeEventSource[] = [];
  listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

  constructor(public url: string) {
    FakeEventSource.all.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {}

  emit(type: string, data = '') {
    this.listeners.get(type)?.forEach((listener) => listener({ data } as MessageEvent<string>));
  }
}

const EARLIER = '2026-12-14T08:00:00.000Z';
const LATER = '2026-12-14T09:00:00.000Z';

const row = (id: number, values: Partial<Row> = {}): Row => ({
  id,
  title: `Task ${id}`,
  updatedAt: EARLIER,
  ...values,
});

const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const hear = async (...changes: Change[]) => {
  act(() =>
    FakeEventSource.all.at(-1)?.emit(
      'changes',
      JSON.stringify(
        changes.map((change) => ({
          collection: 'tasks',
          operation: 'update',
          updatedAt: LATER,
          ...change,
        })),
      ),
    ),
  );

  await wait(5_000);
};

describe('a list that hears a change made elsewhere', () => {
  let asked: URLSearchParams[];
  let server: { docs: Row[]; totalDocs: number };

  const open = (props: Record<string, unknown> = {}) =>
    render(
      <ListFrameClient
        createLabel="New task"
        hasCreateButton={false}
        isEmpty={false}
        listProps={
          {
            collectionSlug: 'tasks',
            columnState: [
              { accessor: 'title', active: true },
              { accessor: 'notes', active: false },
            ],
            Table: null,
            viewType: 'list',
          } as never
        }
        newDocumentURL="/x"
        NoResults={null}
        summary={{
          columns: {},
          preferenceKey: 'x',
          saved: {},
          version: 'v1',
          where: { done: { equals: false } },
        }}
        tabs={[]}
        viewDefaults={{}}
        {...props}
      />,
    );

  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    versions.length = 0;
    FakeEventSource.all = [];
    asked = [];
    server = { docs: [row(3), row(2), row(1)], totalDocs: 90 };
    state.data = { docs: [row(3), row(2), row(1)], limit: 3, page: 2, totalDocs: 90 };
    state.isGroupingBy = false;
    vi.stubGlobal('EventSource', FakeEventSource);

    vi.stubGlobal('fetch', (_url: string, init: { body: string }) => {
      asked.push(new URLSearchParams(init.body));

      return Promise.resolve({ json: () => Promise.resolve(server), ok: true });
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks once for the page it shows, and does not render again when nothing on it changed', async () => {
    open();
    await hear({ id: 50 }, { id: 51 }, { id: 52, operation: 'create' });

    expect(refresh).not.toHaveBeenCalled();
    expect(asked.map((query) => Object.fromEntries(query))).toEqual([
      {
        depth: '0',
        draft: 'true',
        limit: '3',
        page: '2',
        'select[title]': 'true',
        'select[updatedAt]': 'true',
        sort: '-title',
        'where[done][equals]': 'false',
      },
    ]);
  });

  it.each([
    ['a record enters the page', () => (server.docs = [row(9), row(3), row(2)])],
    ['the page moves to another order', () => server.docs.reverse()],
    ['the count changes', () => (server.totalDocs = 91)],
    ['a shown value changes', () => (server.docs[1] = row(2, { title: 'Renamed by a hook' }))],
    ['the page empties', () => (server.docs = [])],
  ])('renders again when %s', async (_case, change) => {
    change();
    open();
    await hear({ id: 50 });

    expect(asked).toHaveLength(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('renders again without asking when a record on the page was saved or deleted', async () => {
    open();
    await hear({ id: 2 });

    expect(refresh).toHaveBeenCalledTimes(1);

    await hear({ id: 3, operation: 'delete' });

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(asked).toEqual([]);
  });

  it("ignores a save the page already shows, such as this tab's own", async () => {
    state.data = { ...state.data, docs: [row(3), row(2, { updatedAt: LATER }), row(1)] };
    open();
    await hear({ id: 2 });

    expect(asked).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("renders once for this tab's own save in the panel, and again when someone else follows it", async () => {
    open();

    act(() =>
      panel.hear?.({ doc: row(2, { updatedAt: LATER }), operation: 'update', type: 'saved' }),
    );

    await wait(100);
    await hear({ id: 2 });

    expect(refresh).toHaveBeenCalledTimes(1);

    await hear({ id: 2, updatedAt: '2026-12-14T09:00:01.000Z' });

    expect(refresh).toHaveBeenCalledTimes(2);

    await hear({ id: 2, operation: 'delete' });

    expect(refresh).toHaveBeenCalledTimes(3);
    expect(asked).toEqual([]);
  });

  it('renders again when the page cannot be asked for', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve({ json: () => Promise.resolve({}), ok: false }));
    open();
    await hear({ id: 50 });

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('always renders again when grouped, empty, filtered on the server alone, or with its own content', async () => {
    open({ summary: undefined });
    await hear({ id: 50 });

    expect(refresh).toHaveBeenCalledTimes(1);

    cleanup();
    open({ BeforeListTable: <p>Open tasks</p> });
    await hear({ id: 50 });

    expect(refresh).toHaveBeenCalledTimes(2);

    cleanup();
    state.isGroupingBy = true;
    open();
    await hear({ id: 50 });

    expect(refresh).toHaveBeenCalledTimes(3);

    cleanup();
    state.isGroupingBy = false;
    state.data = { docs: [], limit: 3, page: 1, totalDocs: 0 };
    open();
    await hear({ id: 50 });

    expect(refresh).toHaveBeenCalledTimes(4);
    expect(asked).toEqual([]);
  });

  it('asks again for the totals, which count records on every page', async () => {
    open();

    const before = versions.at(-1);

    await hear({ id: 50 });

    expect(refresh).not.toHaveBeenCalled();
    expect(versions.at(-1)).not.toBe(before);
  });

  it('asks for the page after the stream was away, and renders only what it missed', async () => {
    open();

    const drop = async () => {
      act(() => FakeEventSource.all.at(-1)?.emit('error'));
      await wait(1_000);
      act(() => FakeEventSource.all.at(-1)?.emit('open'));
      await wait(5_000);
    };

    await drop();

    expect(asked).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();

    server.totalDocs = 91;
    await drop();

    expect(asked).toHaveLength(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('spreads the tabs that hear one change over a second', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);

    open();

    act(() =>
      FakeEventSource.all[0]?.emit(
        'changes',
        JSON.stringify([{ collection: 'tasks', id: 50, operation: 'update', updatedAt: LATER }]),
      ),
    );

    await wait(749);

    expect(asked).toHaveLength(0);

    await wait(1);

    expect(asked).toHaveLength(1);

    random.mockRestore();
  });
});
