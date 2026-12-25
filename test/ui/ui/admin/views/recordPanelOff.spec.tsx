import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ permissions: { collections: { tasks: { read: true } } } }),
  ConfirmationModal: () => null,
  toast: { error: vi.fn() },
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { panel: false, views: [] } }, useAsTitle: 'title' },
      fields: [{ name: 'title', type: 'text' }],
      labels: { singular: 'Task' },
      slug: 'tasks',
    }),
  }),
  useDocumentEvents: () => ({ mostRecentUpdate: undefined }),
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: vi.fn() }),
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => new URLSearchParams(),
  useServerFunctions: () => ({ serverFunction: vi.fn() }),
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useCellEditSlot, useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

const { useRecordLinks } =
  await import('../../../../../packages/ui/src/admin/views/panel/useRecordLinks.js');

let panel: ReturnType<typeof useRecordPanel>;
let cells: ReturnType<typeof useCellEditSlot>;

function Tree({ trash = false }: { trash?: boolean }) {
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
        <div className="table">
          <table>
            <tbody>
              <tr data-id="42">
                <td data-title-cell="">
                  <a href="/admin/collections/tasks/42" id="link">
                    Title
                  </a>
                </td>
                <td id="cell">
                  <span id="text">cell</span>
                </td>
                <td>
                  <input id="check" type="checkbox" />
                </td>
                <td>
                  <a href="/admin/collections/people/7" id="other">
                    Person
                  </a>
                </td>
                <td data-cell-edit="" id="edit">
                  edit
                </td>
                <td data-title-cell="" id="title">
                  Plain title
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </main>
    </RecordPanelProvider>
  );
}

const stay = (event: MouseEvent) => event.preventDefault();

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/collections/tasks');
  mocks.push.mockReset();
  document.addEventListener('click', stay);
});

afterEach(() => {
  document.removeEventListener('click', stay);
  vi.restoreAllMocks();
});

const click = (id: string, init: MouseEventInit = {}) =>
  act(() => {
    document
      .getElementById(id)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
  });

describe('list rows with the record panel off', () => {
  it('opens the full edit page from a plain click anywhere on the row', () => {
    render(<Tree />);

    expect(panel.enabled).toBe(false);

    click('text');

    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledWith('/admin/collections/tasks/42');
  });

  it.each(['link', 'check', 'edit'])('leaves a click on %s to the control itself', (id) => {
    render(<Tree />);

    click(id);

    expect(mocks.push).not.toHaveBeenCalled();
  });

  it.each(['title', 'text'])('leaves a Cmd-click on %s to the browser', (id) => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<Tree />);

    click(id, { metaKey: true });

    expect(open).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('opens nothing from a trash row', () => {
    render(<Tree trash />);

    click('cell');

    expect(mocks.push).not.toHaveBeenCalled();
  });
});

describe('an open cell edit with the record panel off', () => {
  const settle = () =>
    act(async () => {
      for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
    });

  function editing(saves: Promise<boolean>) {
    const commit = vi.fn(() => saves);

    act(() => cells.setCellEdit({ commit, pending: () => true }));

    return commit;
  }

  const clickEvent = (id: string, init: MouseEventInit = {}) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });

    act(() => {
      document.getElementById(id)!.dispatchEvent(event);
    });

    return event;
  };

  const reaches = (id: string, init: MouseEventInit = {}) => {
    const seen = vi.fn();

    document.addEventListener('click', seen);
    const event = clickEvent(id, init);
    document.removeEventListener('click', seen);

    return seen.mock.calls.length === 1 && seen.mock.calls[0]?.[0] === event;
  };

  it('saves the cell, then follows a title link once', async () => {
    render(<Tree />);
    const commit = editing(Promise.resolve(true));

    expect(reaches('link')).toBe(false);

    await settle();

    expect(commit).toHaveBeenCalledOnce();
    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledWith('/admin/collections/tasks/42');
  });

  it('stays on the list when the cell fails to save', async () => {
    render(<Tree />);
    editing(Promise.resolve(false));

    clickEvent('link');
    await settle();

    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('stays on the list when the save throws', async () => {
    render(<Tree />);
    editing(Promise.reject(new Error('network')));

    clickEvent('link');
    await settle();

    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('saves the cell, then opens the row once', async () => {
    render(<Tree />);
    const commit = editing(Promise.resolve(true));

    clickEvent('text');
    await settle();

    expect(commit).toHaveBeenCalledOnce();
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it('navigates once when a title link is clicked twice while the cell saves', async () => {
    render(<Tree />);
    let saved: (value: boolean) => void = () => undefined;
    let pending = true;
    const saving = new Promise<boolean>((resolve) => {
      saved = resolve;
    });

    const commit = vi.fn(() =>
      saving.then((value) => {
        pending = false;

        return value;
      }),
    );

    act(() => cells.setCellEdit({ commit, pending: () => pending }));
    clickEvent('link', { detail: 1 });
    clickEvent('link', { detail: 2 });
    saved(true);
    await settle();

    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  function hanging() {
    let pending = true;
    let saved: (value: boolean) => void = () => undefined;
    const commit = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          saved = resolve;
        }),
    );

    act(() => cells.setCellEdit({ commit, pending: () => pending }));

    return {
      commit,
      save: (value: boolean) => saved(value),
      stop: () => {
        pending = false;
      },
    };
  }

  it('opens the row at once when the cell stops pending while an earlier leave waits', async () => {
    render(<Tree />);
    const edit = hanging();

    clickEvent('link');
    await settle();

    expect(mocks.push).not.toHaveBeenCalled();

    edit.stop();
    clickEvent('text');

    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(edit.commit).toHaveBeenCalledOnce();
  });

  it('opens the row at once after the cell edit closes mid-save, and drops the earlier leave', async () => {
    render(<Tree />);
    const edit = hanging();

    clickEvent('link');
    await settle();
    act(() => cells.setCellEdit(undefined));
    clickEvent('text');

    expect(mocks.push).toHaveBeenCalledTimes(1);

    edit.save(true);
    await settle();

    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it('waits on the new cell edit, not the closed one, when a leave is queued again', async () => {
    render(<Tree />);
    const first = hanging();

    clickEvent('link');
    await settle();
    act(() => cells.setCellEdit(undefined));

    const second = hanging();

    clickEvent('text');
    await settle();
    first.save(true);
    await settle();

    expect(mocks.push).not.toHaveBeenCalled();

    second.save(true);
    await settle();

    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it('keeps the row where it is when the cell fails to save', async () => {
    render(<Tree />);
    editing(Promise.resolve(false));

    clickEvent('text');
    await settle();

    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('leaves a title link native when no cell edit is pending', async () => {
    render(<Tree />);
    const commit = vi.fn(() => Promise.resolve(true));
    act(() => cells.setCellEdit({ commit, pending: () => false }));

    expect(reaches('link')).toBe(true);

    await settle();

    expect(commit).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it.each([
    ['Cmd', { metaKey: true }],
    ['Ctrl', { ctrlKey: true }],
    ['Shift', { shiftKey: true }],
    ['Alt', { altKey: true }],
  ])('leaves a %s-click on the title link to the browser', async (_key, init) => {
    render(<Tree />);
    const commit = editing(Promise.resolve(true));

    expect(reaches('link', init)).toBe(true);

    await settle();

    expect(commit).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('leaves a link with its own target to the browser', async () => {
    render(<Tree />);
    document.getElementById('link')!.setAttribute('target', '_blank');
    const commit = editing(Promise.resolve(true));

    expect(reaches('link')).toBe(true);

    await settle();

    expect(commit).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('leaves a link to another collection to the browser', async () => {
    render(<Tree />);
    const commit = editing(Promise.resolve(true));

    expect(reaches('other')).toBe(true);

    await settle();

    expect(commit).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
