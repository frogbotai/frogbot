import {
  ConfigProvider,
  DocumentEventsProvider,
  DocumentInfoProvider,
  Form,
  LivePreviewProvider,
  LivePreviewWindow,
  ModalProvider,
  OperationProvider,
  RouterAdapterContext,
  type RouterAdapterContextValue,
  ServerFunctionsProvider,
  UploadHandlersProvider,
  useLivePreviewContext,
} from '@payloadcms/ui';
import { act, render, waitFor } from '@testing-library/react';
import type { ClientConfig, FormState } from 'payload';
import { afterEach, expect, it, vi } from 'vitest';

import type { RecordChangesEvent } from '../../../../../packages/ui/src/admin/views/records/useRecordChanges.js';

const changes = vi.hoisted(() => ({
  hear: undefined as ((event: RecordChangesEvent) => void) | undefined,
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/useRecordChanges.js', () => ({
  useRecordChanges: ({ onChange }: { onChange: (event: RecordChangesEvent) => void }) => {
    changes.hear = onChange;
  },
}));

const { PanelRecordChanges } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelRecordChanges.client.js');

const { origin } = window.location;
const before = { id: 7, title: 'Before', updatedAt: '2026-12-14T08:00:00.000Z' };
const after = { id: 7, title: 'After', updatedAt: '2026-12-14T09:00:00.000Z' };

const formState = ({ id, title }: typeof before): FormState => ({
  id: { initialValue: id, value: id },
  title: { initialValue: title, value: title },
});

const initialState = formState(before);
const router = { searchParams: new URLSearchParams() } as RouterAdapterContextValue;

const config = Object.assign({} as ClientConfig, {
  admin: {},
  collections: [{ slug: 'pages' }],
  globals: [],
  routes: { admin: '/admin', api: '/api' },
});

const record = {
  collectionSlug: 'pages',
  currentEditor: { id: 1, collection: 'users' },
  hasPublishedDoc: false,
  id: 7,
  initialData: before,
  initialState,
  isLocked: false,
  lastUpdateTime: 0,
  mostRecentVersionIsAutosaved: false,
  unpublishedVersionCount: 0,
  versionCount: 1,
};

const Preview = () =>
  useLivePreviewContext().url ? <LivePreviewWindow collectionSlug="pages" /> : null;

function Panel() {
  return (
    <DocumentInfoProvider {...record}>
      <LivePreviewProvider isLivePreviewEnabled isLivePreviewing url={`${origin}/pages/home`}>
        <OperationProvider operation="update">
          <Form initialState={initialState} isDocumentForm>
            <PanelRecordChanges />
            <Preview />
          </Form>
        </OperationProvider>
      </LivePreviewProvider>
    </DocumentInfoProvider>
  );
}

function renderPanel() {
  const { container } = render(
    <RouterAdapterContext value={router}>
      <ConfigProvider config={config}>
        <ModalProvider>
          <UploadHandlersProvider>
            <ServerFunctionsProvider
              serverFunction={() => Promise.resolve({ state: formState(after) })}
            >
              <DocumentEventsProvider>
                <Panel />
              </DocumentEventsProvider>
            </ServerFunctionsProvider>
          </UploadHandlersProvider>
        </ModalProvider>
      </ConfigProvider>
    </RouterAdapterContext>,
  );

  const iframe = container.querySelector<HTMLIFrameElement>('#live-preview-iframe');

  return vi.spyOn(iframe!.contentWindow!, 'postMessage');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('a save from elsewhere sends the preview the new values, never the ones they replace', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ docs: [after] }))),
  );

  const post = renderPanel();
  const sent = () => post.mock.calls.map(([message]) => message.data?.title ?? message.type);

  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', { origin, data: { type: 'payload-live-preview', ready: true } }),
    );
  });

  expect(sent()).toContain('Before');

  post.mockClear();

  act(() =>
    changes.hear?.({
      changes: [{ collection: 'pages', id: 7, operation: 'update', updatedAt: after.updatedAt }],
      resync: false,
    }),
  );

  await waitFor(() => expect(sent()).toContain('payload-document-event'));

  expect(sent()).toContain('After');
  expect(sent()).not.toContain('Before');
});
