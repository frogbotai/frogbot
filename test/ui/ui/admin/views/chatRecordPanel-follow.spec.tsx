import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ permissions: { collections: {} } }),
  ConfirmationModal: () => null,
  toast: { error: vi.fn() },
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({ slug: 'posts', admin: {} }),
  }),
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: vi.fn() }),
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

const { SidePanelProvider, useSidePanel } =
  await import('../../../../../packages/ui/src/components/side-panel-host.js');

const { ChatWithPanelContext } =
  await import('../../../../../packages/ui/src/admin/views/Chat/panelContext.client.js');

type Panel = ReturnType<typeof useRecordPanel>;

type Side = NonNullable<ReturnType<typeof useSidePanel>>;

let record: Panel;
let side: Side;
let sentContext: unknown;

function Capture() {
  record = useRecordPanel();
  side = useSidePanel()!;

  return null;
}

function CaptureSide() {
  side = useSidePanel()!;

  return null;
}

function FakeChat({ contextParts }: { contextParts?: unknown }) {
  sentContext = contextParts;

  return null;
}

function EmbeddedRecord() {
  const entry = useSidePanel()?.entry;
  const id = entry?.id.split('/')[1];

  return entry ? (
    <RecordPanelProvider collectionSlug="posts" onClose={() => side.close()} record={id}>
      <Capture />
    </RecordPanelProvider>
  ) : null;
}

describe('embedded record panel moving to another record', () => {
  beforeEach(() => window.history.replaceState(null, '', '/admin/chats/1'));
  afterEach(() => vi.restoreAllMocks());

  it('names the record the panel now shows after switchTo', () => {
    render(
      <SidePanelProvider>
        <CaptureSide />
        <ChatWithPanelContext agent="support" ChatComponent={FakeChat as never} />
        <EmbeddedRecord />
      </SidePanelProvider>,
    );

    act(() => void side.open({ id: 'posts/3', kind: 'record', label: 'Launch plan' }));
    act(() => record.switchTo(9));

    expect(record.state).toMatchObject({ id: '9', mode: 'edit' });
    expect(window.location.search).toBe('?panel=record:posts/9');
    expect(side.entry?.id).toBe('posts/9');
    expect(sentContext).toEqual([
      { type: 'data-panel-context', data: expect.objectContaining({ id: 'posts/9' }) },
    ]);
  });

  it('keeps the saved title in the entry while the form has unsaved edits', () => {
    render(
      <SidePanelProvider>
        <CaptureSide />
        <EmbeddedRecord />
      </SidePanelProvider>,
    );

    act(() => void side.open({ id: 'posts/3', kind: 'record', label: 'posts/3' }));
    act(() => record.setForm({ modified: false, title: 'Launch plan' }));

    expect(side.entry?.label).toBe('Launch plan');

    act(() => record.setForm({ modified: true, title: 'Launch plan EDITED' }));

    expect(side.entry?.label).toBe('Launch plan');

    act(() => record.setForm({ modified: false, title: 'Launch plan EDITED' }));

    expect(side.entry?.label).toBe('Launch plan EDITED');
  });
});
