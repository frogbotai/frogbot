import { act, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  docInfo: {} as Record<string, unknown>,
  fields: [{ name: 'title', type: 'text' }] as Array<Record<string, unknown>>,
  leave: undefined as undefined | { onCancel: () => void; onConfirm: () => void },
  mostRecentUpdate: undefined as Record<string, unknown> | undefined,
  openModal: vi.fn(),
  push: vi.fn(),
  search: new URLSearchParams(),
  serverFunction: vi.fn(),
}));

vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ permissions: { collections: {} } }),
  ConfirmationModal: (props: {
    modalSlug: string;
    onCancel: () => void;
    onConfirm: () => void;
  }) => {
    if (props.modalSlug === 'fb-record-panel-leave') mocks.leave = props;

    return null;
  },
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button onClick={onClick} type="button">
      {children}
    </button>
  ),
  RenderFields: () => null,
  toast: { error: vi.fn() },
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { panel: { width: 560 }, views: [] } }, useAsTitle: 'title' },
      fields: mocks.fields,
      labels: { singular: 'Task' },
      slug: 'tasks',
      versions: { drafts: { autosave: { interval: 100 } } },
    }),
  }),
  useDocumentEvents: () => ({ mostRecentUpdate: mocks.mostRecentUpdate }),
  useDocumentInfo: () => mocks.docInfo,
  useFormInitializing: () => false,
  useField: () => ({ setValue: vi.fn(), value: 'Hello' }),
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: mocks.openModal }),
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => mocks.search,
  useServerFunctions: () => ({
    serverFunction: (...args: unknown[]) => mocks.serverFunction(...args) as unknown,
  }),
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/PanelConfig.client.js', () => ({
  PanelConfig: ({ children }: { children: ReactNode }) => <>{children}</>,
  usePanelLayout: () => ({
    collectionConfig: { fields: mocks.fields, labels: { singular: 'Task' } },
    properties: [],
    titlePath: 'title',
  }),
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useCellEditSlot, useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

const { RecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanel.client.js');

const { useRecordLinks } =
  await import('../../../../../packages/ui/src/admin/views/panel/useRecordLinks.js');

const { RecordPanelTitle } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelTitle.client.js');

let panel: ReturnType<typeof useRecordPanel>;
let cells: ReturnType<typeof useCellEditSlot>;
const found = () => Promise.resolve({ json: () => Promise.resolve({ id: 5 }), ok: true });
const fetchMock = vi.fn(found);

function Tree({ children, trash = false }: { children?: ReactNode; trash?: boolean }) {
  const ref = useRef<HTMLElement>(null);

  function Capture() {
    panel = useRecordPanel();
    cells = useCellEditSlot();
    useRecordLinks({ collectionSlug: 'tasks', disabled: trash, viewRef: ref });

    return null;
  }

  return (
    <RecordPanelProvider collectionSlug="tasks">
      <main ref={ref}>
        <Capture />
        {children}
        <RecordPanel viewRef={ref} />
      </main>
    </RecordPanelProvider>
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/collections/tasks');
  mocks.docInfo = {};
  mocks.fields = [{ name: 'title', type: 'text' }];
  mocks.search = new URLSearchParams();
  mocks.mostRecentUpdate = undefined;
  mocks.openModal.mockReset();
  mocks.push.mockReset();
  mocks.serverFunction.mockReset();
  mocks.serverFunction.mockResolvedValue({ data: {}, Panel: <div id="form" /> });
  fetchMock.mockReset();
  fetchMock.mockImplementation(found);
  vi.stubGlobal('fetch', fetchMock);
});

describe('record panel', () => {
  it('keeps its create form when a nested drawer creates a record in the same collection', async () => {
    const { rerender } = render(<Tree />);
    act(() => panel.create({ title: 'typed but unsaved' }));
    await waitFor(() => expect(document.getElementById('form')).not.toBeNull());

    mocks.mostRecentUpdate = {
      doc: { id: 99 },
      drawerSlug: 'doc-drawer_tasks_1_abc',
      entitySlug: 'tasks',
      id: 99,
      operation: 'create',
      updatedAt: 'now',
    };

    rerender(<Tree />);

    expect(panel.state.mode).toBe('create');
    expect(panel.openId).toBeUndefined();
  });

  it('switches to the draft an autosave collection creates as the form opens', async () => {
    mocks.serverFunction.mockResolvedValueOnce({ created: 9 });
    render(<Tree />);
    act(() => panel.create({}));

    await waitFor(() => expect(panel.openId).toBe('9'));

    expect(panel.state).toMatchObject({ id: '9', mode: 'edit' });
  });

  it('switches to the record its own create form saved', async () => {
    const { rerender } = render(<Tree />);
    act(() => panel.create({}));
    await waitFor(() => expect(document.getElementById('form')).not.toBeNull());

    mocks.mostRecentUpdate = {
      doc: { id: 7 },
      entitySlug: 'tasks',
      id: 7,
      operation: 'create',
      updatedAt: 'now',
    };

    rerender(<Tree />);

    expect(panel.openId).toBe('7');
  });

  it('hands views the doc from the save event, with no request for it', async () => {
    mocks.search = new URLSearchParams('record=5');
    const { rerender } = render(<Tree />);
    await waitFor(() => expect(document.getElementById('form')).not.toBeNull());

    const events: unknown[] = [];

    act(() => {
      panel.subscribe((event) => events.push(event));
    });

    mocks.mostRecentUpdate = {
      doc: { _status: 'draft', id: 5, title: 'draft title' },
      drawerSlug: 'fb-record-panel',
      entitySlug: 'tasks',
      id: 5,
      operation: 'update',
      updatedAt: 'now',
    };

    rerender(<Tree />);

    expect(events).toEqual([
      {
        doc: { _status: 'draft', id: 5, title: 'draft title' },
        operation: 'update',
        type: 'saved',
      },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the open record when the page hands down a new server function', async () => {
    mocks.search = new URLSearchParams('record=5');
    const { rerender } = render(<Tree />);
    await waitFor(() => expect(document.getElementById('form')).not.toBeNull());

    rerender(<Tree />);
    await act(() => Promise.resolve());

    expect(mocks.serverFunction).toHaveBeenCalledTimes(1);
  });

  it('opens nothing from a trash row', () => {
    render(
      <Tree trash>
        <div className="table">
          <table>
            <tbody>
              <tr data-id="42">
                <td>
                  <a href="/admin/collections/tasks/trash/42">Trashed</a>
                </td>
                <td id="cell">cell</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Tree>,
    );

    act(() => document.getElementById('cell')!.click());

    expect(panel.openId).toBeUndefined();
  });

  it('ignores a link whose path is not valid percent-encoding', () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };

    const stay = (event: MouseEvent) => event.preventDefault();
    window.addEventListener('error', onError);
    document.addEventListener('click', stay);

    render(
      <Tree>
        <a href="/admin/collections/tasks/%E0%A4%A" id="bad">
          Bad
        </a>
      </Tree>,
    );

    act(() => document.getElementById('bad')!.click());
    window.removeEventListener('error', onError);
    document.removeEventListener('click', stay);

    expect(errors).toEqual([]);
    expect(panel.openId).toBeUndefined();
  });

  it('makes the title read-only without update access to its field', () => {
    mocks.docInfo = {
      docPermissions: { fields: { title: { read: true, update: false } }, update: true },
      hasSavePermission: true,
      id: 1,
      isTrashed: false,
    };

    const { container } = render(<RecordPanelTitle />);

    expect(container.querySelector('textarea')?.readOnly).toBe(true);
  });

  it('makes the title read-only when the field is admin.readOnly', () => {
    mocks.docInfo = { docPermissions: { update: true }, hasSavePermission: true, isTrashed: false };
    mocks.fields = [{ admin: { readOnly: true }, name: 'title', type: 'text' }];
    const { container } = render(<RecordPanelTitle />);

    expect(container.querySelector('textarea')?.readOnly).toBe(true);
  });

  it('keeps the title editable with update access', () => {
    mocks.docInfo = {
      docPermissions: { fields: { title: { read: true, update: true } }, update: true },
      hasSavePermission: true,
      id: 1,
      isTrashed: false,
    };

    const { container } = render(<RecordPanelTitle />);

    expect(container.querySelector('textarea')?.readOnly).toBe(false);
  });
});

describe('record panel drill-in', () => {
  const recordParam = () => new URL(window.location.href).searchParams.get('record');

  async function openFromView(id: string, title: string) {
    act(() => panel.open(id));
    await waitFor(() => expect(panel.openId).toBe(id));
    act(() => panel.setForm({ modified: false, title }));
  }

  it('moves with push into a record opened from the panel, pop on back, and switch otherwise', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');

    expect(panel.lastNav).toBe('switch');

    act(() => panel.open('2', { from: 'panel' }));

    expect(panel.lastNav).toBe('push');

    act(() => panel.back());
    await waitFor(() => expect(panel.openId).toBe('1'));

    expect(panel.lastNav).toBe('pop');

    act(() => panel.open('3'));

    expect(panel.lastNav).toBe('switch');
  });

  it('remembers the parent of a record opened from inside the panel, in memory only', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');

    act(() => panel.open('2', { from: 'panel' }));

    expect(panel.openId).toBe('2');
    expect(panel.parent).toEqual({
      collection: 'tasks',
      id: '1',
      title: 'Budget feature',
    });
    expect(recordParam()).toBe('2');
    expect(window.location.search).not.toContain('1');
  });

  it('keeps the parent of a record created from inside the panel, through its first save', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');

    act(() => panel.create({ parent: 1 }, { from: 'panel' }));

    expect(panel.state).toMatchObject({ initialData: { parent: 1 }, mode: 'create' });
    expect(panel.parent).toEqual({ collection: 'tasks', id: '1', title: 'Budget feature' });

    act(() => panel.switchTo(9));

    expect(panel.openId).toBe('9');
    expect(panel.parent?.id).toBe('1');

    act(() => panel.create());

    expect(panel.parent).toBeUndefined();
  });

  it('switches from a record only while the panel still shows it, even from an older render', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');

    const earlier = panel;

    act(() => panel.switchTo('77'));
    act(() => earlier.switchTo('1', { from: '5' }));

    expect(panel.openId).toBe('77');

    act(() => earlier.switchTo('1', { from: '77' }));

    expect(panel.openId).toBe('1');
  });

  it('starts fresh when a record opens from the view, or the panel closes or expands', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));

    act(() => panel.open('3'));

    expect(panel.parent).toBeUndefined();

    act(() => panel.open('4', { from: 'panel' }));

    expect(panel.parent?.id).toBe('3');

    act(() => panel.close());

    expect(panel.parent).toBeUndefined();

    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));
    act(() => panel.expand());

    expect(panel.parent).toBeUndefined();
  });

  it('clears the parents when the open record is deleted', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));

    act(() => panel.reset());

    expect(panel.parent).toBeUndefined();
    expect(panel.state.mode).toBe('closed');
  });

  it('goes back to the parent, keeping the ones before it', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));
    act(() => panel.setForm({ modified: false, title: 'Spec the cap rules' }));
    act(() => panel.open('3', { from: 'panel' }));

    act(() => panel.back());

    await waitFor(() => expect(panel.openId).toBe('2'));

    expect(panel.parent?.id).toBe('1');
    expect(recordParam()).toBe('2');
  });

  it('asks before going back over unsaved edits', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));
    act(() => panel.setForm({ modified: true, title: 'Spec the cap rules' }));

    act(() => panel.back());

    expect(mocks.openModal).toHaveBeenCalledWith('fb-record-panel-leave');
    expect(panel.openId).toBe('2');
  });

  it('skips a parent deleted meanwhile, and drops the back link when none is left', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));
    act(() => panel.open('3', { from: 'panel' }));

    const gone = (url: unknown) => /\/tasks\/2\?/.test(String(url));

    fetchMock.mockImplementation(((url: unknown) =>
      Promise.resolve({
        json: () => Promise.resolve({ id: 5 }),
        ok: !gone(url),
        status: gone(url) ? 404 : 200,
      })) as never);

    act(() => panel.back());
    await waitFor(() => expect(panel.openId).toBe('1'));

    expect(panel.parent).toBeUndefined();

    act(() => panel.open('4', { from: 'panel' }));

    fetchMock.mockImplementation((() =>
      Promise.resolve({ json: () => Promise.resolve({}), ok: false, status: 404 })) as never);

    act(() => panel.back());
    await waitFor(() => expect(panel.parent).toBeUndefined());

    expect(panel.openId).toBe('4');
  });

  it('stays closed when the panel closes while back is still checking the parent', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));

    let resolve!: (value: unknown) => void;
    fetchMock.mockImplementation((() => new Promise((r) => (resolve = r))) as never);

    act(() => panel.back());
    act(() => panel.close());

    expect(panel.state.mode).toBe('closed');

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    resolve({ json: () => Promise.resolve({ id: 1 }), ok: true });

    await waitFor(() => expect(panel.state.mode).not.toBe('closed'), { timeout: 300 }).catch(
      () => undefined,
    );

    expect(panel.state.mode).toBe('closed');
  });

  it('stays put and keeps the parent when the check fails for a network error', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));

    fetchMock.mockImplementation(() => Promise.reject(new TypeError('offline')));

    act(() => panel.back());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    await waitFor(() => expect(panel.parent).toBeUndefined(), { timeout: 300 }).catch(
      () => undefined,
    );

    expect(panel.parent?.id).toBe('1');
    expect(panel.openId).toBe('2');
  });

  function pendingFetch() {
    let resolve!: (value: unknown) => void;
    fetchMock.mockImplementation((() => new Promise((r) => (resolve = r))) as never);

    return () => resolve({ json: () => Promise.resolve({ id: 1 }), ok: true });
  }

  it('does not jump to the parent when Open full page is pressed while back is checking', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));
    const resolve = pendingFetch();

    act(() => panel.back());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    act(() => panel.expand());

    expect(mocks.push).toHaveBeenCalledWith('/admin/collections/tasks/2');

    resolve();
    await waitFor(() => expect(panel.openId).toBe('1'), { timeout: 300 }).catch(() => undefined);

    expect(panel.openId).toBe('2');
    expect(recordParam()).toBe('2');
  });

  it('asks before dropping edits made while back was still checking the parent', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));
    const resolve = pendingFetch();

    act(() => panel.back());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    act(() => panel.setForm({ modified: true, title: 'Spec the cap rules' }));
    resolve();

    await waitFor(() =>
      expect(mocks.openModal.mock.calls.length || panel.openId !== '2').toBeTruthy(),
    );

    expect(mocks.openModal).toHaveBeenCalledWith('fb-record-panel-leave');
    expect(panel.openId).toBe('2');
  });

  it('asks once about edits made before back, after they are confirmed away', async () => {
    render(<Tree />);
    await openFromView('1', 'Budget feature');
    act(() => panel.open('2', { from: 'panel' }));
    act(() => panel.setForm({ modified: true, title: 'Spec the cap rules' }));
    const resolve = pendingFetch();

    act(() => panel.back());
    act(() => mocks.leave!.onConfirm());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    resolve();

    await waitFor(() =>
      expect(mocks.openModal.mock.calls.length > 1 || panel.openId === '1').toBe(true),
    );

    expect(mocks.openModal).toHaveBeenCalledTimes(1);
    expect(panel.openId).toBe('1');
  });
});

describe('record panel motion', () => {
  const aside = () => document.querySelector<HTMLElement>('aside.fb-record-panel');

  it('stays mounted while it slides out, then leaves and gives the view its width back', async () => {
    render(<Tree />);
    act(() => panel.open('1'));
    await waitFor(() => expect(document.getElementById('form')).not.toBeNull());

    expect(aside()?.dataset.phase).toBe('open');
    expect(document.querySelector('main')?.classList).toContain('collection-view--panel-open');

    act(() => panel.close());

    expect(aside()?.dataset.phase).toBe('closing');
    expect(document.querySelector('main')?.classList).toContain('collection-view--panel-open');

    act(() => {
      aside()!.dispatchEvent(new Event('animationend', { bubbles: true }));
    });

    expect(aside()).toBeNull();
    expect(document.querySelector('main')?.classList).not.toContain('collection-view--panel-open');
  });

  it('slides a copy of the parent out of the way when a record opens from inside the panel', async () => {
    render(<Tree />);
    act(() => panel.open('1'));
    await waitFor(() => expect(document.getElementById('form')).not.toBeNull());

    act(() => panel.open('2', { from: 'panel' }));

    await waitFor(() =>
      expect(document.querySelector('.fb-record-panel__layer')?.getAttribute('data-record')).toBe(
        'edit:tasks:2',
      ),
    );

    const copy = document.querySelector<HTMLElement>('.fb-record-panel__copy');

    expect(document.querySelector('.fb-record-panel__layer')?.getAttribute('data-nav')).toBe(
      'push',
    );
    expect(copy?.dataset.nav).toBe('push');
    expect(copy?.inert).toBe(true);
    expect(copy?.querySelector('[id]')).toBeNull();
    expect(document.querySelectorAll('#form')).toHaveLength(1);
  });

  describe('when the record can’t show', () => {
    it('keeps the panel and ?record= open on a missing record, and Close closes it', async () => {
      mocks.search = new URLSearchParams('record=999999');
      window.history.replaceState(null, '', '/admin/collections/tasks?record=999999');
      mocks.serverFunction.mockResolvedValue({ notFound: true });
      render(<Tree />);

      await screen.findByText("This task was deleted or you don't have access.");

      expect(panel.openId).toBe('999999');
      expect(window.location.search).toBe('?record=999999');

      const message = document.querySelector<HTMLElement>('.fb-record-panel-message')!;

      act(() => within(message).getByRole('button', { name: 'general:close' }).click());

      expect(panel.state.mode).toBe('closed');
    });

    it('says a trashed record is in the trash', async () => {
      mocks.search = new URLSearchParams('record=5');
      mocks.serverFunction.mockResolvedValue({ notFound: true, trashed: true });
      render(<Tree />);

      expect(await screen.findByText('This task is in the trash')).toBeTruthy();
    });

    it('shows a load failure in place, and Retry loads the record', async () => {
      mocks.search = new URLSearchParams('record=5');
      mocks.serverFunction.mockRejectedValueOnce(new Error('Failed to fetch'));
      render(<Tree />);

      await screen.findByText("Couldn't load this task");

      expect(screen.getByText('Failed to fetch')).toBeTruthy();
      expect(panel.openId).toBe('5');

      act(() => screen.getByRole('button', { name: 'Retry' }).click());

      await waitFor(() => expect(document.getElementById('form')).not.toBeNull());

      expect(mocks.serverFunction).toHaveBeenCalledTimes(2);
      expect(screen.queryByText("Couldn't load this task")).toBeNull();
    });
  });

  describe('leaving an autosaved record', () => {
    it('saves the pending edit and moves on without asking', async () => {
      render(<Tree />);
      act(() => panel.open('1'));
      await waitFor(() => expect(panel.openId).toBe('1'));
      const flush = vi.fn(() => Promise.resolve(true));
      act(() => panel.setForm({ autosave: true, flush, modified: true }));

      await act(() => {
        panel.open('2');

        return Promise.resolve();
      });

      expect(flush).toHaveBeenCalledOnce();
      expect(mocks.openModal).not.toHaveBeenCalled();
      expect(panel.openId).toBe('2');
    });

    it('asks when the pending edit fails to save', async () => {
      render(<Tree />);
      act(() => panel.open('1'));
      await waitFor(() => expect(panel.openId).toBe('1'));

      act(() =>
        panel.setForm({ autosave: true, flush: () => Promise.resolve(false), modified: true }),
      );

      await act(() => {
        panel.open('2');

        return Promise.resolve();
      });

      expect(mocks.openModal).toHaveBeenCalledWith('fb-record-panel-leave');
      expect(panel.openId).toBe('1');
    });
  });

  describe('guarding without asking', () => {
    const settle = () =>
      act(async () => {
        for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
      });

    async function dirty(form: { autosave?: boolean; flush?: () => Promise<boolean> }) {
      render(<Tree />);
      act(() => panel.open('1'));
      await waitFor(() => expect(panel.openId).toBe('1'));
      act(() => panel.setForm({ modified: true, ...form }));
    }

    it('runs the action on a clean form', () => {
      render(<Tree />);
      const action = vi.fn();
      const held = vi.fn();

      act(() => panel.guard(action, { ask: false, held }));

      expect(action).toHaveBeenCalledOnce();
      expect(held).not.toHaveBeenCalled();
    });

    it('saves an autosaved form, then runs the action', async () => {
      await dirty({ autosave: true, flush: () => Promise.resolve(true) });
      const action = vi.fn();
      const held = vi.fn();

      act(() => panel.guard(action, { ask: false, held }));
      await settle();

      expect(action).toHaveBeenCalledOnce();
      expect(held).not.toHaveBeenCalled();
      expect(mocks.openModal).not.toHaveBeenCalled();
    });

    it('holds when the form reports edits made while the autosave was saving', async () => {
      let finish!: (saved: boolean) => void;
      const flush = () => new Promise<boolean>((resolve) => (finish = resolve));

      await dirty({ autosave: true, flush });
      const action = vi.fn();
      const held = vi.fn();

      act(() => panel.guard(action, { ask: false, held }));
      act(() => panel.setForm({ autosave: true, flush, modified: true }));
      finish(true);
      await settle();

      expect(action).not.toHaveBeenCalled();
      expect(held).toHaveBeenCalledOnce();
    });

    it('runs the action when the form reports clean after the autosave', async () => {
      let finish!: (saved: boolean) => void;
      const flush = () => new Promise<boolean>((resolve) => (finish = resolve));

      await dirty({ autosave: true, flush });
      const action = vi.fn();

      act(() => panel.guard(action, { ask: false, held: vi.fn() }));
      act(() => panel.setForm({ autosave: true, flush, modified: false }));
      finish(true);
      await settle();

      expect(action).toHaveBeenCalledOnce();
    });

    it.each([
      ['edits it can’t autosave', {}],
      ['an autosave that fails', { autosave: true, flush: () => Promise.resolve(false) }],
      [
        'an autosave that throws',
        { autosave: true, flush: () => Promise.reject(new Error('network')) },
      ],
    ])('holds with no dialog on %s', async (_case, form) => {
      await dirty(form);
      const action = vi.fn();
      const held = vi.fn();

      act(() => panel.guard(action, { ask: false, held }));
      await settle();

      expect(held).toHaveBeenCalledOnce();
      expect(action).not.toHaveBeenCalled();
      expect(mocks.openModal).not.toHaveBeenCalled();
      expect(panel.openId).toBe('1');
    });

    it('runs held when the person stays in the leave dialog, and the action when they leave', async () => {
      await dirty({});
      const action = vi.fn();
      const held = vi.fn();

      act(() => panel.guard(action, { held }));

      expect(mocks.openModal).toHaveBeenCalledWith('fb-record-panel-leave');

      act(() => mocks.leave!.onCancel());

      expect(held).toHaveBeenCalledOnce();
      expect(action).not.toHaveBeenCalled();

      act(() => panel.guard(action, { held }));
      act(() => mocks.leave!.onConfirm());

      expect(action).toHaveBeenCalledOnce();
      expect(held).toHaveBeenCalledOnce();
    });

    it('runs held when a cell edit fails to save before an ordinary leave', async () => {
      render(<Tree />);
      const action = vi.fn();
      const held = vi.fn();

      act(() => cells.setCellEdit({ commit: () => Promise.resolve(false), pending: () => true }));
      act(() => panel.guard(action, { held }));
      await settle();

      expect(held).toHaveBeenCalledOnce();
      expect(action).not.toHaveBeenCalled();
    });

    it('holds over an open cell edit without saving it', () => {
      render(<Tree />);
      const commit = vi.fn(() => Promise.resolve(true));
      const action = vi.fn();
      const held = vi.fn();

      act(() => cells.setCellEdit({ commit, pending: () => true }));
      act(() => panel.guard(action, { ask: false, held }));

      expect(held).toHaveBeenCalledOnce();
      expect(action).not.toHaveBeenCalled();
      expect(commit).not.toHaveBeenCalled();
    });
  });

  describe('leaving with a cell edit open', () => {
    const settle = () =>
      act(async () => {
        for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
      });

    it('saves the cell first, then runs the action once', async () => {
      render(<Tree />);
      const order: string[] = [];
      const commit = vi.fn(() => {
        order.push('commit');

        return Promise.resolve(true);
      });

      const action = vi.fn(() => order.push('action'));

      act(() => cells.setCellEdit({ commit, pending: () => true }));
      act(() => panel.guard(action));

      expect(action).not.toHaveBeenCalled();

      await settle();

      expect(order).toEqual(['commit', 'action']);
    });

    it.each([
      ['fails to save', () => Promise.resolve(false)],
      ['throws', () => Promise.reject(new Error('network'))],
    ])('never runs the action when the cell %s', async (_case, saves) => {
      render(<Tree />);
      const action = vi.fn();

      act(() => cells.setCellEdit({ commit: saves, pending: () => true }));
      act(() => panel.guard(action));
      await settle();

      expect(action).not.toHaveBeenCalled();
      expect(mocks.openModal).not.toHaveBeenCalled();
    });

    it('runs the action at once when the open cell is unmodified', () => {
      render(<Tree />);
      const commit = vi.fn(() => Promise.resolve(true));
      const action = vi.fn();

      act(() => cells.setCellEdit({ commit, pending: () => false }));
      act(() => panel.guard(action));

      expect(action).toHaveBeenCalledOnce();
      expect(commit).not.toHaveBeenCalled();
    });

    it('forgets a cell edit once it closes', () => {
      render(<Tree />);
      const commit = vi.fn(() => Promise.resolve(true));
      const action = vi.fn();

      act(() => cells.setCellEdit({ commit, pending: () => true }));
      act(() => cells.setCellEdit(undefined));
      act(() => panel.guard(action));

      expect(action).toHaveBeenCalledOnce();
      expect(commit).not.toHaveBeenCalled();
    });

    it('saves the cell, then the autosaved panel form, then moves on', async () => {
      render(<Tree />);
      act(() => panel.open('1'));
      await waitFor(() => expect(panel.openId).toBe('1'));
      const order: string[] = [];
      const commit = vi.fn(() => {
        order.push('cell');

        return Promise.resolve(true);
      });

      const flush = vi.fn(() => {
        order.push('form');

        return Promise.resolve(true);
      });

      act(() => panel.setForm({ autosave: true, flush, modified: true }));
      act(() => cells.setCellEdit({ commit, pending: () => true }));
      act(() => panel.open('2'));
      await settle();

      expect(order).toEqual(['cell', 'form']);
      expect(panel.openId).toBe('2');
    });

    it('asks about the panel form only after the cell saves', async () => {
      render(<Tree />);
      act(() => panel.open('1'));
      await waitFor(() => expect(panel.openId).toBe('1'));
      let saved: (value: boolean) => void = () => undefined;
      const commit = vi.fn(
        () =>
          new Promise<boolean>((resolve) => {
            saved = resolve;
          }),
      );

      act(() => panel.setForm({ modified: true }));
      act(() => cells.setCellEdit({ commit, pending: () => true }));
      act(() => panel.open('2'));

      expect(mocks.openModal).not.toHaveBeenCalled();

      saved(true);
      await settle();

      expect(mocks.openModal).toHaveBeenCalledWith('fb-record-panel-leave');
      expect(panel.openId).toBe('1');
    });
  });

  describe('after a drill-in', () => {
    const layer = () => document.querySelector<HTMLElement>('.fb-record-panel__layer');
    const copies = () => document.querySelectorAll('.fb-record-panel__copy');

    beforeEach(() => {
      mocks.serverFunction.mockImplementation(({ args }: { args: { id?: string } }) =>
        Promise.resolve({
          data: {},
          Panel: (
            <div data-id={args.id} id="form">
              <input defaultValue={`Record ${args.id}`} id="field-title" name="title" />
            </div>
          ),
        }),
      );
    });

    afterEach(() => {
      document.querySelector('.app-header')?.remove();
    });

    async function drillIn() {
      act(() => panel.open('1'));
      await waitFor(() => expect(layer()?.dataset.record).toBe('edit:tasks:1'));
      act(() => panel.open('2', { from: 'panel' }));
      await waitFor(() => expect(layer()?.dataset.record).toBe('edit:tasks:2'));

      expect(panel.lastNav).toBe('push');

      copies().forEach((node) => node.remove());
    }

    it('treats a record reached through the URL as a switch, with no push slide', async () => {
      const { rerender } = render(<Tree />);
      await drillIn();

      window.history.replaceState(null, '', '/admin/collections/tasks?record=3');
      mocks.search = new URLSearchParams('record=3');
      rerender(<Tree />);

      await waitFor(() => expect(layer()?.dataset.record).toBe('edit:tasks:3'));

      expect(panel.lastNav).toBe('switch');
      expect(layer()?.dataset.nav).not.toBe('push');
      expect(copies()).toHaveLength(0);
    });

    it('treats a Duplicate as a switch, with no push slide', async () => {
      render(<Tree />);
      await drillIn();

      act(() => panel.switchTo('9', { from: '2' }));

      await waitFor(() => expect(layer()?.dataset.record).toBe('edit:tasks:9'));

      expect(panel.lastNav).toBe('switch');
      expect(layer()?.dataset.nav).not.toBe('push');
      expect(copies()).toHaveLength(0);
    });

    it('keeps the copy until its own slide ends, not a child animation', async () => {
      render(<Tree />);
      act(() => panel.open('1'));
      await waitFor(() => expect(layer()?.dataset.record).toBe('edit:tasks:1'));
      act(() => panel.open('2', { from: 'panel' }));
      await waitFor(() => expect(layer()?.dataset.record).toBe('edit:tasks:2'));

      const copy = document.querySelector<HTMLElement>('.fb-record-panel__copy')!;

      copy.querySelector('input')!.dispatchEvent(new Event('animationend', { bubbles: true }));

      expect(copy.isConnected).toBe(true);

      copy.dispatchEvent(new Event('animationend', { bubbles: true }));

      expect(copy.isConnected).toBe(false);
    });

    it('keeps the pinned top through the closing slide when the header has scrolled away', async () => {
      const header = document.createElement('header');

      header.className = 'app-header';
      header.getBoundingClientRect = () => ({ bottom: -300 }) as DOMRect;
      document.body.prepend(header);
      render(<Tree />);
      act(() => panel.open('1'));
      await waitFor(() => expect(layer()?.dataset.record).toBe('edit:tasks:1'));

      expect(aside()?.style.getPropertyValue('--fb-record-panel-top')).toBe('0px');

      act(() => panel.close());

      expect(aside()?.dataset.phase).toBe('closing');
      expect(aside()?.style.getPropertyValue('--fb-record-panel-top')).toBe('0px');
    });
  });
});
