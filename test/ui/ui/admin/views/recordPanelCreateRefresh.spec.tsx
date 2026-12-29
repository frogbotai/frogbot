import { act, render } from '@testing-library/react';
import { type ReactNode, Suspense, use, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  modified: false,
  refresh: vi.fn(),
  search: new URLSearchParams(),
}));

vi.mock('@payloadcms/ui', () => ({
  ConfirmationModal: () => null,
  useAuth: () => ({ permissions: { collections: { tasks: { read: true } } } }),
  useConfig: () => ({
    config: { collections: [{ slug: 'tasks' }], routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { panel: { width: 560 } } } },
      fields: [{ name: 'title', type: 'text' }],
      labels: { singular: 'Task' },
      slug: 'tasks',
    }),
  }),
  useDocumentInfo: () => ({
    collectionSlug: 'tasks',
    getDocPreferences: () => Promise.resolve({}),
    id: '2',
  }),
  useDocumentTitle: () => ({ title: 'Spec' }),
  useFormModified: () => mocks.modified,
  useLivePreviewContext: () => ({ isLivePreviewing: false }),
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: vi.fn() }),
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useRouter: () => ({ push: vi.fn(), refresh: mocks.refresh, replace: mocks.refresh }),
  useSearchParams: () => mocks.search,
  useStepNav: () => ({ setStepNav: vi.fn(), stepNav: [] }),
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/saveDraft.js', () => ({
  useFlushDraft: () => () => Promise.resolve(true),
}));

const { PanelBridge } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelSlots.client.js');

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

const { useLiveRefresh, usePageRefresh } =
  await import('../../../../../packages/ui/src/admin/views/records/useLiveRefresh.js');

const { whenChangesFree } = await import('../../../../../packages/ui/src/hooks/use-change-hold.js');

let panel: ReturnType<typeof useRecordPanel>;
let refresh: () => void;

function View() {
  panel = useRecordPanel();
  refresh = useLiveRefresh();

  return null;
}

const recordParam = () => new URL(window.location.href).searchParams.get('record');

describe('the record panel’s create form and live refreshes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.refresh.mockReset();
    window.history.replaceState(null, '', '/admin/collections/tasks');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('refreshes the view only after the saved record’s ?record= is in the URL', async () => {
    const seen: (null | string)[] = [];

    mocks.refresh.mockImplementation(() => seen.push(recordParam()));

    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => panel.create());

    expect(panel.state.mode).toBe('create');

    act(() => {
      refresh();
      vi.runAllTimers();
    });

    expect(mocks.refresh).not.toHaveBeenCalled();

    await act(async () => {
      panel.switchTo(15);
      await Promise.resolve();
    });

    expect(seen).toEqual(['15']);

    unmount();
  });

  it('still applies pushed row changes while the create form is open', () => {
    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => panel.create());

    const applied = vi.fn();

    whenChangesFree(applied);

    expect(applied).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('runs the held refresh when the create form closes without a save', async () => {
    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => panel.create());

    act(() => {
      refresh();
      vi.runAllTimers();
    });

    expect(mocks.refresh).not.toHaveBeenCalled();

    await act(async () => {
      panel.close();
      await Promise.resolve();
    });

    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('drops the held refresh when the view goes away with the create form open', async () => {
    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => panel.create());

    act(() => {
      refresh();
      vi.runAllTimers();
    });

    unmount();
    await Promise.resolve();

    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('refreshes right away when the panel is not creating', () => {
    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => {
      refresh();
      vi.runAllTimers();
    });

    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    unmount();
  });
});

describe('unsaved edits in the open record and live refreshes', () => {
  const list = (record = true) => (
    <RecordPanelProvider collectionSlug="tasks">
      <View />
      {record ? <PanelBridge /> : null}
    </RecordPanelProvider>
  );

  const changeElsewhere = () =>
    act(() => {
      refresh();
      vi.runAllTimers();
    });

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.refresh.mockReset();
    window.history.replaceState(null, '', '/admin/collections/tasks?record=2');
  });

  afterEach(() => {
    mocks.modified = false;
    vi.useRealTimers();
  });

  it('refreshes the list while the open record has no unsaved edits', () => {
    const { unmount } = render(list());

    changeElsewhere();

    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    unmount();
  });

  it.each([
    ['saved', true],
    ['closed', false],
  ])('holds the refresh until the edits are %s, then runs it once', async (_, record) => {
    mocks.modified = true;

    const { rerender, unmount } = render(list());

    changeElsewhere();
    changeElsewhere();

    expect(mocks.refresh).not.toHaveBeenCalled();

    mocks.modified = false;

    await act(async () => {
      rerender(list(record));
      await Promise.resolve();
    });

    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    unmount();
  });
});

describe('?record= while a refresh is in flight', () => {
  const shown = Promise.resolve();
  let land: () => void;
  let save: ReturnType<typeof usePageRefresh>;
  let show: (rows: Promise<void>) => void;

  function Panel() {
    panel = useRecordPanel();

    return null;
  }

  function Frame({ children }: { children: ReactNode }) {
    save = usePageRefresh();

    return children;
  }

  function Rows() {
    const [rows, setRows] = useState(shown);

    show = setRows;
    use(rows);

    return null;
  }

  const later = (run: () => void) =>
    act(async () => {
      run();
      await Promise.resolve();
    });

  const landed = () => later(() => land());

  async function openList({ phone = false, view = <Panel /> } = {}) {
    vi.stubGlobal('matchMedia', () => ({ matches: phone }));

    let rendered: ReturnType<typeof render>;

    await act(async () => {
      rendered = render(
        <Frame>
          <RecordPanelProvider collectionSlug="tasks">
            {view}
            <Suspense>
              <Rows />
            </Suspense>
          </RecordPanelProvider>
        </Frame>,
      );

      await shown;
    });

    return rendered!;
  }

  async function openWhileRefreshing(phone = false) {
    const rendered = await openList({ phone, view: <View /> });

    await later(() => {
      refresh();
      vi.runAllTimers();
    });

    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    return rendered;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/admin/collections/tasks');
    mocks.refresh.mockReset();

    mocks.refresh.mockImplementation(() =>
      show(
        new Promise((resolve) => {
          land = resolve;
        }),
      ),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the record at once, and changes the URL when the refresh has landed', async () => {
    const { unmount } = await openWhileRefreshing();

    await later(() => panel.open('2'));
    await later(() => panel.open('3'));

    expect(panel.state).toMatchObject({ id: '3', mode: 'edit' });
    expect(recordParam()).toBeNull();

    await landed();

    expect(recordParam()).toBe('3');
    expect(panel.state).toMatchObject({ id: '3', mode: 'edit' });

    unmount();
  });

  it('gives a phone sheet one history entry, whatever it showed during the refresh', async () => {
    const { unmount } = await openWhileRefreshing(true);
    const entries = window.history.length;

    await later(() => panel.open('2'));
    await later(() => panel.open('3'));
    await landed();

    expect(recordParam()).toBe('3');
    expect(window.history.length).toBe(entries + 1);

    unmount();
  });

  it('leaves the URL alone when the panel closed again during the refresh', async () => {
    const { unmount } = await openWhileRefreshing(true);
    const entries = window.history.length;

    await later(() => panel.open('2'));
    await later(() => panel.close());
    await landed();

    expect(recordParam()).toBeNull();
    expect(window.history.length).toBe(entries);

    unmount();
  });

  it('leaves the URL of the next page alone when the view goes away first', async () => {
    const { unmount } = await openList();

    await later(() => void save());

    await later(() => panel.open('2'));
    window.history.replaceState(null, '', '/admin/collections/notes');
    unmount();
    await landed();

    expect(recordParam()).toBeNull();
  });

  describe('closing a phone sheet', () => {
    const popped = () =>
      new Promise((resolve) => {
        window.addEventListener('popstate', resolve, { once: true });
      });

    const seen: (null | string)[] = [];

    beforeEach(() => {
      vi.useRealTimers();
      seen.length = 0;
    });

    const watch = () => mocks.refresh.mockImplementation(() => seen.push(recordParam()));

    it('starts the refresh that waited only once the sheet has left the URL', async () => {
      const { unmount } = await openList({ phone: true });

      await later(() => panel.open('2'));
      await later(() => void save());
      watch();

      await later(() => {
        panel.close();
        void save();
      });

      const back = popped();

      await landed();
      await act(() => back);

      expect(seen).toEqual([null]);

      unmount();
    });

    it('starts the next refresh only once the sheet has left the URL', async () => {
      const { unmount } = await openList({ phone: true });

      await later(() => panel.open('2'));
      watch();

      const back = popped();

      await later(() => {
        panel.close();
        void save();
      });

      await act(() => back);

      expect(seen).toEqual([null]);

      unmount();
    });
  });
});
