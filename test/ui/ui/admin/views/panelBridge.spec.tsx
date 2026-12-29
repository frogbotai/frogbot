import { act, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createContext, use, useEffect, useMemo, useRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Nav = { label: string }[];

const Doc = createContext({ id: '', title: '' });

const StepNavState = createContext<{ setStepNav: (nav: Nav) => void; stepNav: Nav }>({
  setStepNav: () => undefined,
  stepNav: [],
});

const mocks = vi.hoisted(() => ({
  flush: () => Promise.resolve(true),
  serverFunction: vi.fn(),
}));

vi.mock('@payloadcms/ui', () => ({
  ConfirmationModal: () => null,
  LoadingOverlay: () => null,
  useAuth: () => ({ permissions: { collections: {} } }),
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { panel: { width: 560 }, views: [] } }, useAsTitle: 'title' },
      fields: [{ name: 'title', type: 'text' }],
      labels: { singular: 'Task' },
      slug: 'tasks',
    }),
  }),
  useDocumentEvents: () => ({ mostRecentUpdate: undefined }),
  useDocumentInfo: () => ({
    collectionSlug: 'tasks',
    getDocPreferences: () => Promise.resolve({}),
    id: use(Doc).id,
  }),
  useDocumentTitle: () => ({ title: use(Doc).title }),
  useFormModified: () => false,
  useLivePreviewContext: () => ({ isLivePreviewing: false }),
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: vi.fn() }),
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useServerFunctions: () => ({ serverFunction: mocks.serverFunction }),
  useStepNav: () => use(StepNavState),
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/PanelConfig.client.js', () => ({
  PanelConfig: ({ children }: { children: ReactNode }) => <>{children}</>,
  usePanelLayout: () => ({
    collectionConfig: { fields: [{ name: 'title', type: 'text' }], labels: { singular: 'Task' } },
    properties: [],
    titlePath: 'title',
  }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/saveDraft.js', () => ({
  useFlushDraft: () => mocks.flush,
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

const { RecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanel.client.js');

const { PanelBridge, ViewStepNav } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelSlots.client.js');

const titles: Record<string, string> = {
  '1': 'Lumen Labs renewal quote',
  '2': 'Lumen Labs renewal',
  '3': 'Priya Raman',
};

let panel: ReturnType<typeof useRecordPanel>;

function Tree() {
  const ref = useRef<HTMLElement>(null);

  function Capture() {
    panel = useRecordPanel();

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

async function opened(id: string) {
  await waitFor(() =>
    expect(document.querySelector(`.fb-record-panel__layer [data-doc="${id}"]`)).not.toBeNull(),
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/collections/tasks');
  vi.stubGlobal('fetch', () => Promise.resolve({ json: () => Promise.resolve({}), ok: true }));

  mocks.serverFunction.mockReset();

  mocks.serverFunction.mockImplementation(({ args }: { args: { id?: string } }) => {
    const id = String(args.id);

    return Promise.resolve({
      data: {},
      Panel: (
        <Doc value={{ id, title: titles[id] }}>
          <div data-doc={id} />
          <PanelBridge />
        </Doc>
      ),
    });
  });
});

describe('panel bridge', () => {
  it('names each parent by its title at every depth and after going back', async () => {
    render(<Tree />);
    act(() => panel.open('1'));
    await opened('1');

    act(() => panel.open('2', { from: 'panel' }));
    await opened('2');

    expect(panel.parent?.title).toBe(titles['1']);

    act(() => panel.open('3', { from: 'panel' }));
    await opened('3');

    expect(panel.parent?.title).toBe(titles['2']);

    act(() => panel.back());
    await opened('2');
    act(() => panel.back());
    await opened('1');

    act(() => panel.open('2', { from: 'panel' }));
    await opened('2');

    expect(panel.parent?.title).toBe(titles['1']);
  });

  it("never draws the record's title in the view's breadcrumb while it is typed", () => {
    const view: Nav = [{ label: 'Tasks' }];
    const drawn: string[] = [];

    function PayloadStepNav() {
      const { title } = use(Doc);
      const { setStepNav } = use(StepNavState);

      useEffect(() => {
        setStepNav([{ label: 'Tasks' }, { label: title }]);
      }, [setStepNav, title]);

      return null;
    }

    function Breadcrumb() {
      const label = use(StepNavState)
        .stepNav.map((item) => item.label)
        .join('/');

      useEffect(() => {
        drawn.push(label);
      });

      return <nav>{label}</nav>;
    }

    function Page({ title }: { title: string }) {
      const [stepNav, setStepNav] = useState(view);
      const kept = useRef(view);
      const value = useMemo(() => ({ setStepNav, stepNav }), [stepNav]);
      const doc = useMemo(() => ({ id: '1', title }), [title]);

      return (
        <StepNavState value={value}>
          <Breadcrumb />
          <ViewStepNav value={kept}>
            <Doc value={doc}>
              <PayloadStepNav />
              <PanelBridge />
            </Doc>
          </ViewStepNav>
        </StepNavState>
      );
    }

    const { rerender } = render(<Page title="S" />);

    for (const title of ['Sp', 'Spe', 'Spec']) rerender(<Page title={title} />);

    expect(new Set(drawn)).toEqual(new Set(['Tasks']));
  });
});
