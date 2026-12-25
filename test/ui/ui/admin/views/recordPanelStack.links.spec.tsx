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
}));

function entity(slug: string) {
  const collection = mocks.collections.find((item) => item.slug === slug);
  if (!collection) return undefined;

  return {
    admin: { custom: { frogbot: { panel: collection.panel ?? { width: 560 } } } },
    fields: [
      { name: 'title', type: 'text' },
      { name: 'project', relationTo: 'projects', type: 'relationship' },
      { name: 'company', relationTo: 'companies', type: 'relationship' },
      { hasMany: true, name: 'links', relationTo: ['projects', 'companies'], type: 'relationship' },
    ],
    labels: { singular: slug },
    slug,
  };
}

vi.mock('@payloadcms/ui', () => ({
  ConfirmationModal: () => null,
  LoadingOverlay: () => null,
  useAuth: () => ({ permissions: { collections: mocks.permissions } }),
  useConfig: () => ({
    config: { collections: mocks.collections, routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) => entity(collectionSlug),
  }),
  useDocumentEvents: () => ({ mostRecentUpdate: undefined }),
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

const { RecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanel.client.js');

const { PanelRelationshipLinks } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelRelationshipLinks.client.js');

let view: ReturnType<typeof useRecordPanel>;
let inside: ReturnType<typeof useRecordPanel>;
const events: unknown[] = [];

function Tree({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  function View() {
    view = useRecordPanel();

    return null;
  }

  function Inside() {
    inside = useRecordPanel();

    return null;
  }

  function Listen() {
    const { subscribe } = useRecordPanel();
    subscribeOnce(subscribe);

    return null;
  }

  return (
    <RecordPanelProvider collectionSlug="tasks">
      <main ref={ref}>
        <View />
        <Listen />
        <RecordPanelRecordScope>
          <Inside />
        </RecordPanelRecordScope>
        {children}
        <RecordPanel viewRef={ref} />
      </main>
    </RecordPanelProvider>
  );
}

let unsubscribe: (() => void) | undefined;

function subscribeOnce(subscribe: (listener: (event: unknown) => void) => () => void) {
  unsubscribe?.();
  unsubscribe = subscribe((event) => events.push(event));
}

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/collections/tasks');

  mocks.collections = [
    { slug: 'tasks' },
    { slug: 'projects' },
    { panel: false, slug: 'companies' },
  ];

  mocks.data = {};

  mocks.permissions = {
    companies: { read: true },
    projects: { read: true },
    tasks: { read: true },
  };

  mocks.push.mockReset();
  mocks.openModal.mockReset();
  mocks.search = new URLSearchParams();
  mocks.serverFunction.mockReset();
  mocks.serverFunction.mockResolvedValue({ data: {}, Panel: <div id="form" /> });
  events.length = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ id: 1 }), ok: true })),
  );
});

async function openTask(id: string, title: string) {
  act(() => view.open(id));
  await waitFor(() => expect(view.openId).toBe(id));
  act(() => view.setForm({ modified: false, title }));
}

async function pushProject(id: string, title: string) {
  act(() => inside.open(id, { collection: 'projects', from: 'panel' }));
  await waitFor(() => expect(view.state).toMatchObject({ collection: 'projects', id }));
  act(() => view.setForm({ modified: false, title }));
}

let probe: ReturnType<typeof useRecordPanel> | undefined;

function Probe({ name }: { name: string }) {
  probe = useRecordPanel();

  return <span data-probe={name} />;
}

describe('a shared link to a collection without the panel', () => {
  it('opens the edit page and never renders the record in the panel', async () => {
    window.history.replaceState(null, '', '/admin/collections/tasks?record=companies:9');
    mocks.search = new URLSearchParams('record=companies:9');
    render(<Tree />);

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/admin/collections/companies/9'));

    const renderedCompanies = mocks.serverFunction.mock.calls.some(
      ([call]) =>
        (call as { args: { collectionSlug: string } }).args.collectionSlug === 'companies',
    );

    expect(renderedCompanies).toBe(false);
    expect(view.state).toEqual({ mode: 'closed' });
  });
});

describe('the body while the next record loads', () => {
  it('stays scoped to the collection it renders', async () => {
    mocks.serverFunction.mockImplementation(({ args }: { args: { collectionSlug: string } }) =>
      Promise.resolve({ data: {}, Panel: <Probe name={args.collectionSlug} /> }),
    );

    const { container } = render(<Tree />);
    await openTask('7', 'Write brief');
    await pushProject('42', 'Website');
    await waitFor(() => expect(container.querySelector('[data-probe="projects"]')).not.toBeNull());

    let release: (value: unknown) => void = () => undefined;

    mocks.serverFunction.mockImplementation(() => new Promise((resolve) => (release = resolve)));
    act(() => view.back());
    await waitFor(() => expect(view.state).toMatchObject({ collection: 'tasks', id: '7' }));

    expect(container.querySelector('[data-probe="projects"]')).not.toBeNull();
    expect(probe?.collectionSlug).toBe('projects');
    expect(probe?.recordParam(42)).toBe('projects:42');

    act(() => probe?.notify({ id: 42, type: 'deleted' }));

    expect(events).toEqual([]);

    act(() => release({ data: {}, Panel: <Probe name="tasks" /> }));
    await waitFor(() => expect(container.querySelector('[data-probe="tasks"]')).not.toBeNull());

    expect(probe?.collectionSlug).toBe('tasks');
  });
});

describe('a has-many chip while its options load', () => {
  it('leaves the drawer in place rather than open the wrong record', async () => {
    mocks.data = {
      links: [
        { relationTo: 'companies', value: 3 },
        { relationTo: 'projects', value: 8 },
      ],
    };

    const { container } = render(
      <Tree>
        <div className="fb-record-panel__body">
          <RecordPanelRecordScope>
            <PanelRelationshipLinks />
            <div className="field-type relationship" id="field-links">
              <div className="relationship--multi-value-label" title="Website">
                <button
                  aria-label="Edit Website"
                  className="relationship--multi-value-label__drawer-toggler"
                  type="button"
                />
              </div>
            </div>
          </RecordPanelRecordScope>
        </div>
      </Tree>,
    );

    await openTask('1', 'Write brief');
    fireEvent.click(container.querySelector('.relationship--multi-value-label__drawer-toggler')!);

    expect(mocks.push).not.toHaveBeenCalled();
    expect(view.state).toMatchObject({ collection: 'tasks', id: '1' });
  });
});
