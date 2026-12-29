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

const { formatRecordParam, parseRecordParam } =
  await import('../../../../../packages/ui/src/admin/views/panel/panelNavigation.js');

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

const recordParam = () => new URL(window.location.href).searchParams.get('record');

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

describe('record param', () => {
  const known = (slug: string) => ['tasks', 'projects'].includes(slug);

  it('reads an id of the view, or <slug>:<id> of another collection', () => {
    expect(parseRecordParam('42', 'tasks', known)).toEqual({ collection: 'tasks', id: '42' });
    expect(parseRecordParam('projects:42', 'tasks', known)).toEqual({
      collection: 'projects',
      id: '42',
    });
    expect(parseRecordParam('nope:42', 'tasks', known)).toEqual({
      collection: 'tasks',
      id: 'nope:42',
    });
    expect(parseRecordParam(undefined, 'tasks', known)).toBeUndefined();
  });

  it('writes the bare id for the view and the slug for another collection', () => {
    expect(formatRecordParam('tasks', 'tasks', '7')).toBe('7');
    expect(formatRecordParam('tasks', 'projects', '42')).toBe('projects:42');
  });
});

describe('record panel stack across collections', () => {
  it('pushes a related project, shows it in the URL, and goes back to the task', async () => {
    render(<Tree />);
    await openTask('1', 'Write brief');

    act(() => inside.open('42', { collection: 'projects', from: 'panel' }));

    expect(view.state).toMatchObject({ collection: 'projects', id: '42', mode: 'edit' });
    expect(view.lastNav).toBe('push');
    expect(view.parent).toEqual({ collection: 'tasks', id: '1', title: 'Write brief' });
    expect(recordParam()).toBe('projects:42');

    await waitFor(() =>
      expect(mocks.serverFunction).toHaveBeenLastCalledWith({
        args: { collectionSlug: 'projects', embedded: false, id: '42' },
        name: 'frogbot-render-record-panel',
      }),
    );

    act(() => view.back());
    await waitFor(() => expect(view.openId).toBe('1'));

    expect(view.state).toMatchObject({ collection: 'tasks', id: '1' });
    expect(view.lastNav).toBe('pop');
    expect(recordParam()).toBe('1');
  });

  it('gives the view no open record while a project is on top, and the panel body the project', async () => {
    render(<Tree />);
    await openTask('1', 'Write brief');

    act(() => inside.open('1', { collection: 'projects', from: 'panel' }));

    expect(view.openId).toBeUndefined();
    expect(view.collectionSlug).toBe('tasks');
    expect(inside.collectionSlug).toBe('projects');
    expect(inside.openId).toBe('1');
    expect(inside.recordParam('1')).toBe('projects:1');
  });

  it('sends the view no saves or deletes of a record of another collection', async () => {
    render(<Tree />);
    await openTask('1', 'Write brief');

    act(() => inside.open('1', { collection: 'projects', from: 'panel' }));
    act(() => inside.notify({ id: 1, type: 'deleted' }));

    expect(events).toEqual([]);

    act(() => view.back());
    await waitFor(() => expect(view.openId).toBe('1'));
    act(() => inside.notify({ id: 1, type: 'deleted' }));

    expect(events).toEqual([{ id: 1, type: 'deleted' }]);
  });

  it('opens records from the panel body in the open record collection by default', async () => {
    render(<Tree />);
    await openTask('1', 'Write brief');

    act(() => inside.open('42', { collection: 'projects', from: 'panel' }));
    act(() => inside.open('43', { from: 'panel' }));

    expect(view.state).toMatchObject({ collection: 'projects', id: '43' });
    expect(view.parent).toMatchObject({ collection: 'projects', id: '42' });
  });

  it('keeps five parents, dropping the oldest', async () => {
    render(<Tree />);
    await openTask('1', 'Root');

    for (const id of ['2', '3', '4', '5', '6', '7']) {
      act(() => inside.open(id, { collection: 'projects', from: 'panel' }));
    }

    expect(view.state).toMatchObject({ collection: 'projects', id: '7' });

    const steps: string[] = [];

    for (let step = 0; step < 6 && view.parent; step += 1) {
      const target = view.parent;
      act(() => view.back());
      await waitFor(() => expect(view.state).toMatchObject({ id: target.id }));
      steps.push(`${target.collection}:${target.id}`);
    }

    expect(steps).toEqual(['projects:6', 'projects:5', 'projects:4', 'projects:3', 'projects:2']);
  });

  it('goes back to a record already in the chain instead of stacking it again', async () => {
    render(<Tree />);
    await openTask('1', 'Write brief');

    act(() => inside.open('42', { collection: 'projects', from: 'panel' }));
    act(() => inside.open('1', { collection: 'tasks', from: 'panel' }));

    expect(view.openId).toBe('1');
    expect(view.parent).toBeUndefined();
    expect(view.lastNav).toBe('pop');
  });

  it('opens the edit page for a collection without the panel or without read access', async () => {
    render(<Tree />);
    await openTask('1', 'Write brief');

    act(() => inside.open('9', { collection: 'companies', from: 'panel' }));

    expect(mocks.push).toHaveBeenLastCalledWith('/admin/collections/companies/9');

    mocks.permissions = { tasks: { read: true } };
    render(<Tree />);
    await openTask('1', 'Write brief');
    act(() => inside.open('42', { collection: 'projects', from: 'panel' }));

    expect(mocks.push).toHaveBeenLastCalledWith('/admin/collections/projects/42');
    expect(view.openId).toBe('1');
  });

  it('opens a new tab on a modifier click', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<Tree />);
    await openTask('1', 'Write brief');

    act(() => inside.open('42', { collection: 'projects', from: 'panel', metaKey: true }));

    expect(open).toHaveBeenCalledWith('/admin/collections/projects/42', '_blank', 'noopener');
    expect(view.openId).toBe('1');
  });

  it('asks before leaving unsaved edits for a related record', async () => {
    render(<Tree />);
    await openTask('1', 'Write brief');
    act(() => view.setForm({ modified: true, title: 'Write brief' }));

    act(() => inside.open('42', { collection: 'projects', from: 'panel' }));

    expect(mocks.openModal).toHaveBeenCalledWith('fb-record-panel-leave');
    expect(view.openId).toBe('1');
  });

  it('reopens a shared link to a record of another collection at the root', () => {
    mocks.search = new URLSearchParams('record=projects:42');
    render(<Tree />);

    expect(view.state).toMatchObject({ collection: 'projects', id: '42', mode: 'edit' });
    expect(view.openId).toBeUndefined();
    expect(view.parent).toBeUndefined();
  });
});

describe('relationship chips in the panel', () => {
  function Chip({ index = 0, multi = false, path = 'project' }) {
    const base = multi ? 'relationship--multi-value-label' : 'relationship--single-value';

    return (
      <div className="field-type relationship" id={`field-${path}`}>
        {Array.from({ length: index + 1 }, (_, at) => (
          <div className={base} key={at} title={`Item ${at}`}>
            <button aria-label="Edit" className={`${base}__drawer-toggler`} type="button">
              <svg />
            </button>
          </div>
        ))}
      </div>
    );
  }

  function Body({ children }: { children: ReactNode }) {
    return (
      <div className="fb-record-panel__body">
        <RecordPanelRecordScope>
          <PanelRelationshipLinks />
          {children}
        </RecordPanelRecordScope>
      </div>
    );
  }

  it('pushes the related record from the open button and relabels it', async () => {
    mocks.data = { project: 42 };
    const { container } = render(
      <Tree>
        <Body>
          <Chip />
        </Body>
      </Tree>,
    );

    await openTask('1', 'Write brief');

    const toggler = container.querySelector<HTMLButtonElement>(
      '.relationship--single-value__drawer-toggler',
    )!;

    await waitFor(() => expect(toggler.getAttribute('aria-label')).toBe('Open Item 0'));

    expect(toggler.classList.contains('fb-panel-open')).toBe(true);

    fireEvent.click(toggler);

    expect(view.state).toMatchObject({ collection: 'projects', id: '42' });
    expect(view.parent).toMatchObject({ collection: 'tasks', id: '1' });
  });

  it('maps a hasMany polymorphic chip to its own value', async () => {
    mocks.data = {
      links: [
        { relationTo: 'projects', value: 3 },
        { relationTo: 'projects', value: { id: 8 } },
      ],
    };

    const { container } = render(
      <Tree>
        <Body>
          <Chip index={1} multi path="links" />
        </Body>
      </Tree>,
    );

    await openTask('1', 'Write brief');

    const togglers = container.querySelectorAll<HTMLButtonElement>(
      '.relationship--multi-value-label__drawer-toggler',
    );

    fireEvent.click(togglers[1]);

    expect(view.state).toMatchObject({ collection: 'projects', id: '8' });
  });
});
