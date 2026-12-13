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

const { RecordPanelProvider, useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useRecordLinks } =
  await import('../../../../../packages/ui/src/admin/views/panel/useRecordLinks.js');

let panel: ReturnType<typeof useRecordPanel>;

function Tree({ trash = false }: { trash?: boolean }) {
  const ref = useRef<HTMLElement>(null);

  function Capture() {
    panel = useRecordPanel();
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

  it('opens a new tab, not the page, on a Cmd-click of the title cell', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<Tree />);

    click('title', { metaKey: true });

    expect(open).toHaveBeenCalledWith('/admin/collections/tasks/42', '_blank', 'noopener');
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('opens nothing from a trash row', () => {
    render(<Tree trash />);

    click('cell');

    expect(mocks.push).not.toHaveBeenCalled();
  });
});
