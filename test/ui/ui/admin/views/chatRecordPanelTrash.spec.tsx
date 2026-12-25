import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getFormState: vi.fn(), serverFunction: vi.fn() }));

vi.mock('@payloadcms/ui', () => ({
  Button: ({ children }: { children: string }) => <button type="button">{children}</button>,
  ConfirmationModal: () => null,
  LoadingOverlay: () => null,
  RenderFields: () => null,
  toast: { error: vi.fn() },
  useAuth: () => ({ permissions: { collections: { posts: { read: true, update: true } } } }),
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { live: true, panel: { width: 560 }, views: [] } } },
      fields: [],
      labels: { plural: 'Posts', singular: 'Post' },
      slug: 'posts',
    }),
  }),
  useDocumentEvents: () => ({ mostRecentUpdate: undefined, reportUpdate: vi.fn() }),
  useDocumentInfo: () => ({
    collectionSlug: 'posts',
    data: { id: 1, updatedAt: '2026-12-13T00:00:00.000Z' },
    id: 1,
    setIsStale: vi.fn(),
  }),
  useForm: () => ({ dispatchFields: vi.fn(), getFields: () => ({}) }),
  useFormBackgroundProcessing: () => false,
  useFormProcessing: () => false,
  useLivePreviewContext: () => undefined,
  useLocale: () => undefined,
  useModal: () => ({
    closeModal: vi.fn(),
    modalState: {},
    isModalOpen: () => false,
    openModal: vi.fn(),
  }),
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useServerFunctions: () => ({
    getFormState: mocks.getFormState,
    serverFunction: mocks.serverFunction,
  }),
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/PanelConfig.client.js', () => ({
  PanelConfig: ({ children }: { children: unknown }) => children,
  usePanelLayout: () => undefined,
}));

const { ChatRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/Chat/ChatRecordPanel.client.js');

const { PanelRecordChanges } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelRecordChanges.client.js');

const { SidePanelProvider } =
  await import('../../../../../packages/ui/src/components/side-panel-host.js');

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
  emit(type: string, data: string) {
    this.listeners.get(type)?.forEach((listener) => listener({ data } as MessageEvent<string>));
  }
}

const Form = () => (
  <div>
    the form <PanelRecordChanges />
  </div>
);

const savedElsewhere = async () => {
  await waitFor(() => expect(FakeEventSource.all).not.toHaveLength(0));

  act(() => {
    for (const source of FakeEventSource.all) {
      source.emit(
        'changes',
        JSON.stringify([
          {
            collection: 'posts',
            id: 1,
            operation: 'update',
            updatedAt: '2026-12-14T00:00:00.000Z',
          },
        ]),
      );
    }
  });
};

describe('a record beside the chat that is trashed or restored elsewhere', () => {
  beforeEach(() => {
    FakeEventSource.all = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ docs: [] })));
    mocks.serverFunction.mockReset();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('shows the record again once someone restores it from the trash', async () => {
    mocks.serverFunction.mockResolvedValueOnce({ notFound: true, trashed: true });
    mocks.serverFunction.mockResolvedValue({ data: { id: 1 }, Panel: <Form /> });

    render(
      <SidePanelProvider param={false}>
        <ChatRecordPanel collection="posts" id="1" />
      </SidePanelProvider>,
    );

    await screen.findByText(/is in the trash/);
    await savedElsewhere();

    await screen.findByText(/the form/);

    expect(screen.queryByText(/is in the trash/)).toBeNull();
  });

  it('says so when the open record is moved to the trash', async () => {
    mocks.serverFunction.mockResolvedValueOnce({ data: { id: 1 }, Panel: <Form /> });
    mocks.serverFunction.mockResolvedValue({ notFound: true, trashed: true });

    render(
      <SidePanelProvider param={false}>
        <ChatRecordPanel collection="posts" id="1" />
      </SidePanelProvider>,
    );

    await screen.findByText(/the form/);
    await savedElsewhere();

    await screen.findByText(/is in the trash/);

    expect(screen.queryByText(/the form/)).toBeNull();
  });
});
