import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ permissions: { collections: {} } }),
  ConfirmationModal: () => null,
  LoadingOverlay: () => null,
  RenderFields: () => null,
  toast: { error: vi.fn() },
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => null,
  }),
  useDocumentEvents: () => ({ mostRecentUpdate: undefined }),
  useDocumentInfo: () => ({}),
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: vi.fn() }),
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useServerFunctions: () => ({ serverFunction: vi.fn(() => new Promise(() => {})) }),
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

const { ChatRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/Chat/ChatRecordPanel.client.js');

const { SidePanelProvider } =
  await import('../../../../../packages/ui/src/components/side-panel-host.js');

describe('ChatRecordPanel', () => {
  it("says a record of a collection the app doesn't have can't be shown", () => {
    render(
      <SidePanelProvider param={false}>
        <ChatRecordPanel collection="nope" id="1" />
      </SidePanelProvider>,
    );

    expect(screen.getByText("This record can't be shown.")).toBeTruthy();
  });
});
