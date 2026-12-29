import { act, cleanup, render } from '@testing-library/react';
import { createContext, type ReactNode, startTransition, use, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: number; title: string; updatedAt: string };

type ListData = { docs: Row[]; limit: number; page: number; totalDocs: number };

type Change = { id: number; operation?: 'create' | 'delete' | 'update'; updatedAt?: string };

const { panel, refresh, state, versions } = vi.hoisted(() => ({
  panel: { hear: undefined as ((event: unknown) => void) | undefined },
  refresh: vi.fn<() => void>(),
  state: {
    isGroupingBy: false,
    query: { sort: '-title' },
  },
  versions: [] as (string | undefined)[],
}));

const ListData = createContext<ListData | undefined>(undefined);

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
    useListQuery: () => ({ ...state, data: use(ListData) }),
    useLocale: () => undefined,
    usePreferences: () => ({ setPreference: () => undefined }),
    useRouter: () => ({ refresh }),
    useSearchParams: () => new URLSearchParams(window.location.search),
    useRouteTransition: () => ({ isTransitioning: false }),
    useServerFunctions: () => ({ serverFunction: () => Promise.resolve({}) }),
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

const wait = async (ms: number) => {
  for (let left = ms; left > 0; left -= 50) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(left, 50));
    });
  }
};

const emit = (...changes: Change[]) =>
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

const hear = async (...changes: Change[]) => {
  emit(...changes);
  await wait(5_000);
};

const savedInPanel = (doc: Row) =>
  act(() => panel.hear?.({ doc, operation: 'update', type: 'saved' }));

describe('a list that hears a change made elsewhere', () => {
  let asked: URLSearchParams[];
  let server: { docs: Row[]; totalDocs: number };
  let shown: ListData;
  let latency: number;
  let onScreen: ListData;
  let land: (data: Partial<ListData>) => Promise<void>;

  const save = (id: number, updatedAt = LATER) => {
    server.docs = server.docs.map((doc) => (doc.id === id ? { ...doc, updatedAt } : doc));
  };

  const answerAfter = (ms: number) =>
    vi.stubGlobal('fetch', (_url: string, init: { body: string; signal: AbortSignal }) => {
      asked.push(new URLSearchParams(init.body));

      const answer = { ...server };

      return new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
        setTimeout(() => resolve({ json: () => Promise.resolve(answer), ok: true }), ms);
      });
    });

  function ServerPage({ children }: { children: ReactNode }) {
    const [page, setPage] = useState<ListData | Promise<ListData>>(shown);
    const data = page instanceof Promise ? use(page) : page;

    onScreen = data;

    land = (next) =>
      act(() => {
        shown = { ...shown, ...next };

        const page = shown;

        startTransition(() =>
          setPage(
            latency ? new Promise((resolve) => setTimeout(() => resolve(page), latency)) : page,
          ),
        );

        return Promise.resolve();
      });

    refresh.mockImplementation(() => {
      shown = { ...shown, ...server };

      const next = shown;

      setPage(latency ? new Promise((resolve) => setTimeout(() => resolve(next), latency)) : next);
    });

    return <ListData value={data}>{children}</ListData>;
  }

  const open = (props: Record<string, unknown> = {}) =>
    render(
      <ServerPage>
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
        />
      </ServerPage>,
    );

  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    versions.length = 0;
    FakeEventSource.all = [];
    asked = [];
    server = { docs: [row(3), row(2), row(1)], totalDocs: 90 };
    shown = { docs: [row(3), row(2), row(1)], limit: 3, page: 2, totalDocs: 90 };
    latency = 0;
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
    vi.restoreAllMocks();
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
    [
      'a shown value disappears',
      () => (server.docs[1] = { id: 2, updatedAt: EARLIER } as unknown as Row),
    ],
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
    save(2);
    await hear({ id: 2 });

    expect(refresh).toHaveBeenCalledTimes(1);

    await hear({ id: 3, operation: 'delete' });

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(asked).toEqual([]);
  });

  it("ignores a save the page already shows, such as this tab's own", async () => {
    shown.docs = [row(3), row(2, { updatedAt: LATER }), row(1)];
    open();
    await hear({ id: 2 });

    expect(asked).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("renders once for this tab's own save in the panel, and again when someone else follows it", async () => {
    open();

    save(2);
    savedInPanel(row(2, { updatedAt: LATER }));
    await wait(100);
    await hear({ id: 2 });

    expect(refresh).toHaveBeenCalledTimes(1);

    save(2, '2026-12-14T09:00:01.000Z');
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
    refresh.mockClear();
    open({ ownContent: true });
    await hear({ id: 50 });

    expect(refresh).toHaveBeenCalledTimes(1);

    cleanup();
    open({ Toolbar: [<p key="open">Open tasks</p>] });
    await hear({ id: 50 });

    expect(refresh).toHaveBeenCalledTimes(2);

    cleanup();
    state.isGroupingBy = true;
    open();
    await hear({ id: 50 });

    expect(refresh).toHaveBeenCalledTimes(3);

    cleanup();
    state.isGroupingBy = false;
    shown = { docs: [], limit: 3, page: 1, totalDocs: 0 };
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

  it('follows the first change after a quiet moment at once, on the page or off it', async () => {
    open();
    emit({ id: 50 });
    await wait(50);

    expect(asked).toHaveLength(1);

    await wait(1_000);
    save(2);
    emit({ id: 2 });
    await wait(50);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(asked).toHaveLength(1);
  });

  it('asks at most once a second in a burst', async () => {
    open();

    for (let id = 50; id < 70; id += 1) {
      emit({ id });
      await wait(10);
    }

    expect(asked).toHaveLength(1);

    await wait(750);

    expect(asked).toHaveLength(1);

    await wait(100);

    expect(asked).toHaveLength(2);

    await wait(5_000);

    expect(asked).toHaveLength(2);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('shows every change of a burst within a second, as often as the list may render', async () => {
    open();

    for (let step = 1; step <= 12; step += 1) {
      server.totalDocs += 1;

      const { totalDocs } = server;

      emit({ id: 100 + step, operation: 'create' });
      await wait(step % 3 ? 150 : 1_050);

      if (step % 3 === 0) expect(shown.totalDocs).toBe(totalDocs);
    }

    expect(refresh.mock.calls.length).toBeLessThanOrEqual(9);
  });

  it("asks about someone else's change heard in one batch with this tab's own panel save", async () => {
    open();
    latency = 3_000;
    save(2);
    savedInPanel(row(2, { updatedAt: LATER }));
    await wait(100);

    expect(refresh).toHaveBeenCalledTimes(1);

    latency = 0;
    server.totalDocs = 91;
    await hear({ id: 2 }, { id: 99, operation: 'create' });

    expect(asked).toHaveLength(1);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(shown.totalDocs).toBe(91);
  });

  it('renders again when a change heard during a refresh undoes the one that refresh shows', async () => {
    open();
    latency = 4_000;
    server.totalDocs = 91;
    await hear({ id: 99, operation: 'create' });

    expect(refresh).toHaveBeenCalledTimes(1);

    latency = 0;
    await wait(5_000);
    latency = 4_000;
    server.totalDocs = 92;
    emit({ id: 98, operation: 'create' });
    await wait(1_500);

    expect(refresh).toHaveBeenCalledTimes(2);

    server.totalDocs = 91;
    emit({ id: 98, operation: 'delete' });
    await wait(10_000);

    expect(refresh).toHaveBeenCalledTimes(3);
    expect(shown.totalDocs).toBe(91);
  });

  it('does not render twice for a save whose refresh is still on its way when its echo arrives', async () => {
    open();
    latency = 3_000;
    save(2);
    savedInPanel(row(2, { updatedAt: LATER }));
    await wait(100);
    await hear({ id: 2 });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(asked).toEqual([]);
  });

  it("renders once for this tab's own panel save when its echo arrives first", async () => {
    open();
    save(2);
    await hear({ id: 2 });
    savedInPanel(row(2, { updatedAt: LATER }));
    await wait(5_000);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('renders a change to a record on the page at once while a slow question is out', async () => {
    answerAfter(30_000);
    open();
    emit({ id: 50 });
    await wait(1_500);

    expect(asked).toHaveLength(1);

    save(2);
    emit({ id: 2 });
    await wait(300);

    expect(refresh).toHaveBeenCalledTimes(1);

    await wait(40_000);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('renders again when a question gets no answer', async () => {
    answerAfter(600_000);
    open();
    emit({ id: 50 });
    await wait(12_000);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('asks once more about a change heard while a question is out', async () => {
    answerAfter(3_000);
    open();
    emit({ id: 50 });
    await wait(1_500);

    server.totalDocs = 91;
    emit({ id: 99, operation: 'create' });
    await wait(10_000);

    expect(asked).toHaveLength(2);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(shown.totalDocs).toBe(91);
  });

  it('asks about the page the person moved to during the wait, and does not render it again', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    open();
    emit({ id: 50 });
    emit({ id: 51 });
    await wait(500);

    server.docs = [row(6), row(5), row(4)];
    await land({ docs: server.docs, page: 1 });
    await wait(5_000);

    expect(asked.map((query) => query.get('page'))).toEqual(['2', '1']);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('renders again a page that lands with rows read before the change it asked about', async () => {
    open();
    await hear({ id: 5 });

    expect(refresh).not.toHaveBeenCalled();

    server.docs = [row(6), row(5, { updatedAt: LATER }), row(4)];
    await land({ docs: [row(6), row(5), row(4)], page: 1 });
    await wait(5_000);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(shown.docs).toEqual(server.docs);
  });

  it('asks when an earlier-stamped save to a record on the page arrives late', async () => {
    shown.docs = [row(3), row(2, { updatedAt: LATER }), row(1)];
    server.docs = [row(3), row(2, { title: 'Slow hook' }), row(1)];
    open();
    await hear({ id: 2, updatedAt: EARLIER });

    expect(asked).toHaveLength(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each(Array.from({ length: 80 }, (_, seed) => seed + 1))(
    'ends with the rows and count the server has after random changes (seed %i)',
    async (seed) => {
      let state = seed;

      const random = (below: number) => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;

        return Math.floor((state / 2 ** 32) * below);
      };

      let clock = 0;
      let online = true;
      const stamp = () => new Date(Date.parse(LATER) + ++clock * 1000).toISOString();
      let records = Array.from({ length: 12 }, (_, index) => ({ ...row(index + 1), done: false }));

      const read = (page: number) => {
        const open = records.filter(({ done }) => !done).sort((a, b) => b.id - a.id);

        return {
          docs: open
            .slice((page - 1) * 3, page * 3)
            .map(({ id, title, updatedAt }) => ({ id, title, updatedAt })),
          totalDocs: open.length,
        };
      };

      vi.stubGlobal('fetch', (_url: string, init: { body: string; signal: AbortSignal }) => {
        const answer = read(Number(new URLSearchParams(init.body).get('page')));

        return new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted')));

          setTimeout(
            () => resolve({ json: () => Promise.resolve(answer), ok: random(10) > 0 }),
            random(2_000),
          );
        });
      });

      shown = { ...read(2), limit: 3, page: 2 };

      server = {
        get docs() {
          return read(shown.page).docs;
        },
        get totalDocs() {
          return read(shown.page).totalDocs;
        },
      };

      open();

      const tell = (change: Change) => {
        if (online) emit(change);
      };

      const update = (values: () => Partial<(typeof records)[number]>) => {
        const index = random(records.length);
        const next = { ...records[index], ...values(), updatedAt: stamp() };

        records = records.with(index, next);
        tell({ id: next.id, updatedAt: next.updatedAt });

        if (!random(3)) savedInPanel(next);
      };

      const reconnect = async (ms: number) => {
        if (online) return;

        await wait(ms);
        online = true;
        act(() => FakeEventSource.all.at(-1)?.emit('open'));
      };

      const steps: (() => Promise<void> | void)[] = [
        () => update(() => ({ title: `Renamed ${clock}` })),
        () => update(() => ({ title: `Renamed ${clock}` })),
        () => update(() => ({ done: random(2) === 0 })),
        () => update(() => ({ done: random(2) === 0 })),
        () => {
          const next = { ...row(100 + clock, { updatedAt: stamp() }), done: false };

          records = [...records, next];
          tell({ id: next.id, operation: 'create', updatedAt: next.updatedAt });
        },
        () => {
          if (records.length < 9) return;

          const [gone] = records.splice(random(records.length), 1);

          records = [...records];
          tell({ id: gone.id, operation: 'delete' });
        },
        async () => {
          const page = 1 + random(2);

          await land({ ...read(page), page });
        },
        () => {
          if (online) act(() => FakeEventSource.all.at(-1)?.emit('error'));
          online = false;
        },
        () => reconnect(5_000),
      ];

      for (let step = 0; step < 8; step++) {
        latency = random(2_000);
        await steps[random(steps.length)]();
        await wait(random(900));
      }

      await reconnect(125_000);

      await wait(20_000);

      expect(onScreen).toEqual({ ...read(shown.page), limit: 3, page: shown.page });
    },
  );

  it('asks with the null and date conditions of its filter', async () => {
    open({
      summary: {
        columns: {},
        preferenceKey: 'x',
        saved: {},
        version: 'v1',
        where: {
          and: [
            { parent: { equals: null } },
            { dueAt: { greater_than: new Date('2026-12-01T00:00:00.000Z') } },
          ],
        },
      },
    });

    await hear({ id: 50 });

    expect(asked[0].get('where[and][0][parent][equals]')).toBe('null');
    expect(asked[0].get('where[and][1][dueAt][greater_than]')).toBe('2026-12-01T00:00:00.000Z');
  });
});
