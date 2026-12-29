import { readFileSync } from 'node:fs';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fields: [{ name: 'title', type: 'text' }] as Array<Record<string, unknown>>,
  mostRecentUpdate: undefined as Record<string, unknown> | undefined,
  openModal: vi.fn(),
  push: vi.fn(),
  search: new URLSearchParams(),
  serverFunction: vi.fn(),
}));

vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ permissions: { collections: {} } }),
  ConfirmationModal: () => null,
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
  useDocumentInfo: () => ({}),
  useFormInitializing: () => false,
  useField: () => ({ setValue: vi.fn(), value: 'Hello' }),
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
  usePanelLayout: () => ({
    collectionConfig: { fields: mocks.fields, labels: { singular: 'Task' } },
    properties: [],
    titlePath: 'title',
  }),
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

const { RecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanel.client.js');

const { useRecordLinks } =
  await import('../../../../../packages/ui/src/admin/views/panel/useRecordLinks.js');

const { usePanelPlacement } =
  await import('../../../../../packages/ui/src/admin/views/panel/usePanelPlacement.js');

let panel: ReturnType<typeof useRecordPanel>;
const found = () => Promise.resolve({ json: () => Promise.resolve({ id: 5 }), ok: true });
const fetchMock = vi.fn(found);

function Tree() {
  const ref = useRef<HTMLElement>(null);

  function Capture() {
    panel = useRecordPanel();
    useRecordLinks({ collectionSlug: 'tasks', viewRef: ref });

    return null;
  }

  return (
    <RecordPanelProvider collectionSlug="tasks">
      <main ref={ref}>
        <Capture />
        <RecordPanel viewRef={ref} />
      </main>
    </RecordPanelProvider>
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/collections/tasks');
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

let phone = false;

beforeEach(() => {
  phone = false;

  vi.stubGlobal('matchMedia', (query: string) => ({
    addEventListener: vi.fn(),
    matches: query.includes('767') ? phone : false,
    removeEventListener: vi.fn(),
  }));

  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect() {}
      observe() {}
    },
  );
});

async function openSheetOn(record: string) {
  phone = true;
  const view = render(<Tree />);
  act(() => panel.open(record));
  await waitFor(() => expect(document.getElementById('form')).not.toBeNull());
  mocks.search = new URLSearchParams({ record });
  view.rerender(<Tree />);

  return view;
}

async function pressBack(rerender: (ui: ReactNode) => void) {
  window.history.replaceState(null, '', '/admin/collections/tasks');
  mocks.search = new URLSearchParams();

  await act(() => {
    rerender(<Tree />);

    return Promise.resolve();
  });
}

describe('record panel phone sheet history', () => {
  it('opening a record pushes an entry, so Back closes the sheet', async () => {
    await openSheetOn('5');

    expect((window.history.state as Record<string, unknown>).fbPanel).toBe(true);
    expect(window.location.search).toBe('?record=5');
  });

  it('Back closes the sheet from popstate alone, since Next may keep the old search params', async () => {
    await openSheetOn('5');
    window.history.replaceState(null, '', '/admin/collections/tasks');

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(panel.state.mode).toBe('closed');
  });

  it('Back saves a waiting autosave edit before closing', async () => {
    const { rerender } = await openSheetOn('5');
    const flush = vi.fn(() => Promise.resolve(true));
    act(() => panel.setForm({ autosave: true, flush, modified: true }));

    await pressBack(rerender);

    expect(flush).toHaveBeenCalledOnce();
    expect(panel.state.mode).toBe('closed');
  });

  it('Back with unsaved edits brings the entry back and asks to leave', async () => {
    const { rerender } = await openSheetOn('5');
    act(() => panel.setForm({ modified: true }));

    await pressBack(rerender);

    expect(mocks.openModal).toHaveBeenCalledWith('fb-record-panel-leave');
    expect(panel.state).toMatchObject({ id: '5', mode: 'edit' });
    expect(window.location.search).toBe('?record=5');
  });

  it('opening Create from an open sheet keeps the sheet’s entry', async () => {
    await openSheetOn('5');
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});

    act(() => panel.create({}));

    expect(panel.state.mode).toBe('create');
    expect(back).not.toHaveBeenCalled();
    expect((window.history.state as Record<string, unknown>).fbPanel).toBe(true);

    back.mockRestore();
  });

  it('closing a Create sheet goes back over the entry it pushed, so Back has none left', () => {
    phone = true;
    render(<Tree />);
    act(() => panel.create({}));

    expect((window.history.state as Record<string, unknown>).fbPanel).toBe(true);

    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});

    act(() => panel.close());

    expect(back).toHaveBeenCalledOnce();

    back.mockRestore();
  });

  it('Back closes a Create sheet when the shallow route listener takes the popstate', () => {
    const shallow = (event: Event) => {
      event.stopImmediatePropagation();
      window.dispatchEvent(new Event('frogbot:shallow-popstate'));
    };

    window.addEventListener('popstate', shallow);
    phone = true;
    render(<Tree />);
    act(() => panel.create({}));
    window.history.replaceState({ frogbotShallowRoute: true }, '', '/admin/collections/tasks');

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(panel.state.mode).toBe('closed');

    window.removeEventListener('popstate', shallow);
  });
});

describe('record panel placement', () => {
  function Host({ viewWidth }: { viewWidth: number }) {
    const ref = useRef<HTMLElement | null>(null);
    const [shown, setShown] = useState(false);
    const { layout } = usePanelPlacement({
      embedded: false,
      phone: false,
      shown,
      viewRef: ref,
      width: 560,
    });

    return (
      <main
        ref={(element) => {
          if (element) element.getBoundingClientRect = () => ({ width: viewWidth }) as DOMRect;
          ref.current = element;
        }}
      >
        <button onClick={() => setShown(true)} type="button">
          open
        </button>
        <output>{shown ? layout : ''}</output>
      </main>
    );
  }

  it.each([
    [1300, 'push'],
    [1200, 'overlay'],
  ])('opens beside a %i px view as %s, by the 720 px rule alone', (viewWidth, expected) => {
    render(<Host viewWidth={viewWidth} />);
    fireEvent.click(screen.getByText('open'));

    expect(screen.getByRole('status').textContent).toBe(expected);
  });

  it('writes the panel width on the view only once a panel opens', () => {
    render(<Host viewWidth={1300} />);

    const width = () => screen.getByRole('main').style.getPropertyValue('--fb-record-panel-width');

    expect(width()).toBe('');

    fireEvent.click(screen.getByText('open'));

    expect(width()).toBe('560px');
  });

  it('changes only the width while the panel is resized, and the classes when the layout does', async () => {
    let resize: (width: number) => void = () => {};

    function Sized() {
      const [width, setWidth] = useState(480);
      const ref = useRef<HTMLElement | null>(null);

      resize = setWidth;

      usePanelPlacement({ embedded: false, phone: false, shown: true, viewRef: ref, width });

      return (
        <main
          ref={(element) => {
            if (element) {
              element.getBoundingClientRect = () => ({ width: 1300 }) as DOMRect;
            }

            ref.current = element;
          }}
        />
      );
    }

    const { unmount } = render(<Sized />);

    const view = screen.getByRole('main');
    const classes: string[] = [];
    const observer = new MutationObserver((records) =>
      records.forEach(() => classes.push(view.className)),
    );

    observer.observe(view, { attributeFilter: ['class'], attributes: true });

    for (const width of [500, 520, 540, 560]) {
      act(() => resize(width));

      expect(view.style.getPropertyValue('--fb-record-panel-width')).toBe(`${width}px`);
    }

    await act(() => Promise.resolve());

    expect(classes).toEqual([]);
    expect(view.className).toBe('collection-view--panel-open');

    act(() => resize(800));

    expect(view.className).toBe('collection-view--panel-overlay');

    act(() => resize(480));

    expect(view.className).toBe('collection-view--panel-open');

    observer.disconnect();

    view.className = '';
    act(() => resize(500));

    expect(view.className).toBe('collection-view--panel-open');

    unmount();

    expect(view.className).toBe('');
  });

  it('keeps the width from restyling everything inside the view, which would inherit it', () => {
    const css = readFileSync('packages/ui/src/admin/views/panel/RecordPanel.css', 'utf8');
    const property = /@property --fb-record-panel-width \{([^}]*)\}/.exec(css)?.[1];

    expect(property).toContain('inherits: false');
  });
});
