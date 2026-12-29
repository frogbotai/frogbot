import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Collection = { panel?: false; slug: string };

const mocks = vi.hoisted(() => ({
  collections: [] as Collection[],
  data: {} as Record<string, unknown>,
  openModal: vi.fn(),
  permissions: {} as Record<string, { read?: boolean }>,
  push: vi.fn(),
  search: new URLSearchParams(),
  serverFunction: vi.fn(),
  update: undefined as unknown,
}));

function entity(slug: string) {
  const collection = mocks.collections.find((item) => item.slug === slug);
  if (!collection) return undefined;

  return {
    admin: { custom: { frogbot: { panel: collection.panel ?? { width: 560 } } } },
    fields: [
      { name: 'title', type: 'text' },
      { admin: { allowEdit: false }, name: 'owner', relationTo: 'projects', type: 'relationship' },
    ],
    labels: { singular: slug },
    slug,
  };
}

vi.mock('@payloadcms/ui', () => ({
  ConfirmationModal: () => null,
  LoadingOverlay: () => null,
  toast: { error: vi.fn() },
  useAuth: () => ({ permissions: { collections: mocks.permissions } }),
  useConfig: () => ({
    config: { collections: mocks.collections, routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) => entity(collectionSlug),
  }),
  useDocumentEvents: () => ({ mostRecentUpdate: mocks.update }),
  useForm: () => ({ getDataByPath: (path: string) => mocks.data[path] }),
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: mocks.openModal }),
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => mocks.search,
  useServerFunctions: () => ({ serverFunction: mocks.serverFunction }),
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/PanelConfig.client.js', () => ({
  PanelConfig: ({ children }: { children: ReactNode }) => <>{children}</>,
  usePanelLayout: () => ({ collectionConfig: entity('tasks'), properties: [] }),
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { RecordPanelRecordScope, useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

const { formatRecordParam, parseRecordParam } =
  await import('../../../../../packages/ui/src/admin/views/panel/panelNavigation.js');

const { RecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanel.client.js');

const { PanelRelationshipLinks } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelRelationshipLinks.client.js');

const { SidePanelProvider, useSidePanel } =
  await import('../../../../../packages/ui/src/components/side-panel-host.js');

const { recordFromEntry } = await import('../../../../../packages/ui/src/chat/panel/entries.js');

let view: ReturnType<typeof useRecordPanel>;
let inside: ReturnType<typeof useRecordPanel>;
const events: unknown[] = [];
let unsubscribe: (() => void) | undefined;

function View() {
  view = useRecordPanel();
  const { subscribe } = view;
  unsubscribe?.();
  unsubscribe = subscribe((event) => events.push(event));

  return null;
}

function Inside() {
  inside = useRecordPanel();

  return null;
}

function Tree({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  return (
    <RecordPanelProvider collectionSlug="tasks">
      <main ref={ref}>
        <View />
        <RecordPanelRecordScope>
          <Inside />
        </RecordPanelRecordScope>
        {children}
        <RecordPanel viewRef={ref} />
      </main>
    </RecordPanelProvider>
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/collections/tasks');
  mocks.collections = [{ slug: 'tasks' }, { slug: 'projects' }];
  mocks.data = {};
  mocks.permissions = { projects: { read: true }, tasks: { read: true } };
  mocks.push.mockReset();
  mocks.openModal.mockReset();
  mocks.search = new URLSearchParams();
  mocks.serverFunction.mockReset();
  mocks.serverFunction.mockResolvedValue({ data: {}, Panel: <div id="form" /> });
  mocks.update = undefined;
  events.length = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ id: 10 }), ok: true })),
  );
});

describe('a document event seen before', () => {
  it('a create form opened after visiting a related record is not replaced by an earlier save', async () => {
    const { rerender } = render(<Tree />);

    act(() => view.create());
    await waitFor(() => expect(mocks.serverFunction).toHaveBeenCalled());

    mocks.update = { doc: { id: 10 }, entitySlug: 'tasks', id: 10, operation: 'create' };
    rerender(<Tree />);
    await waitFor(() => expect(view.openId).toBe('10'));
    act(() => view.setForm({ modified: false, title: 'New task' }));
    await waitFor(() => expect(events).toHaveLength(1));

    act(() => inside.open('42', { collection: 'projects', from: 'panel' }));

    expect(view.state).toMatchObject({ collection: 'projects', id: '42' });

    const calls = mocks.serverFunction.mock.calls.length;

    act(() => view.create());
    await waitFor(() => expect(mocks.serverFunction.mock.calls.length).toBeGreaterThan(calls));

    expect(view.state).toMatchObject({ mode: 'create' });
    expect(events).toHaveLength(1);
  });
});

describe('the record panel inside the chat side panel', () => {
  let record: ReturnType<typeof useRecordPanel>;
  let side: NonNullable<ReturnType<typeof useSidePanel>>;

  function Capture() {
    record = useRecordPanel();
    side = useSidePanel()!;

    return null;
  }

  function Embedded({ collection, id }: { collection: string; id: string }) {
    return (
      <RecordPanelProvider collectionSlug={collection} onClose={() => side.close()} record={id}>
        <Capture />
      </RecordPanelProvider>
    );
  }

  function Host() {
    const entry = useSidePanel()?.entry;
    const shown = entry ? recordFromEntry(entry) : undefined;

    return shown ? <Embedded {...shown} /> : null;
  }

  it('keeps the back link after pushing a record of another collection', () => {
    render(
      <SidePanelProvider>
        <Opener />
        <Host />
      </SidePanelProvider>,
    );

    act(() => void side.open({ id: 'tasks/1', kind: 'record', label: 'Write brief' }));
    act(() => record.setForm({ modified: false, title: 'Write brief' }));
    act(() => record.open('42', { collection: 'projects', from: 'panel' }));

    expect(record.state).toMatchObject({ collection: 'projects', id: '42', mode: 'edit' });
    expect(side.entry?.id).toBe('projects/42');
    expect(record.parent).toEqual({ collection: 'tasks', id: '1', title: 'Write brief' });
  });

  function Opener() {
    side = useSidePanel()!;

    return null;
  }
});

describe('a read-only chip with allowEdit false', () => {
  it('does not open the related record', async () => {
    mocks.data = { owner: 42 };
    const { container } = render(
      <Tree>
        <div className="fb-record-panel__body">
          <RecordPanelRecordScope>
            <PanelRelationshipLinks />
            <div className="field-type relationship relationship--read-only" id="field-owner">
              <div className="relationship--single-value" title="Website">
                <span className="label">Website</span>
              </div>
            </div>
          </RecordPanelRecordScope>
        </div>
      </Tree>,
    );

    act(() => view.open('1'));
    await waitFor(() => expect(view.openId).toBe('1'));

    fireEvent.click(container.querySelector('.label')!);

    expect(view.state).toMatchObject({ collection: 'tasks', id: '1' });
  });
});

describe('ids with a colon', () => {
  it('round-trips a view record whose text id starts with a collection slug', () => {
    const known = (slug: string) => ['tasks', 'projects'].includes(slug);
    const param = formatRecordParam('tasks', 'tasks', 'projects:7');

    expect(parseRecordParam(param, 'tasks', known)).toEqual({
      collection: 'tasks',
      id: 'projects:7',
    });
  });

  it('copy link names a view record whose text id starts with a collection slug', async () => {
    render(<Tree />);

    act(() => view.open('projects:7'));
    await waitFor(() => expect(view.openId).toBe('projects:7'));

    expect(inside.recordParam('projects:7')).toBe('tasks:projects:7');
  });
});
