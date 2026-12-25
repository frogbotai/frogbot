import { act, render, waitFor } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const subscribe = (run: () => void) => {
  window.addEventListener('test-url', run);

  return () => window.removeEventListener('test-url', run);
};

vi.mock('@payloadcms/ui', () => ({
  ConfirmationModal: () => null,
  toast: { error: vi.fn() },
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
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: vi.fn() }),
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () =>
    new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search)),
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useRecordPanel, useRecordPanelEvents } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

let panel: ReturnType<typeof useRecordPanel>;

function Queue() {
  panel = useRecordPanel();

  useRecordPanelEvents((event) => {
    if (event.type === 'closed' && panel.openId === '3') panel.open(7);
  });

  return null;
}

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/collections/tasks');

  const replaceState = window.history.replaceState.bind(window.history);

  window.history.replaceState = (...args) => {
    replaceState(...args);
    window.dispatchEvent(new Event('test-url'));
  };

  vi.stubGlobal('matchMedia', () => ({
    addEventListener: () => undefined,
    matches: false,
    removeEventListener: () => undefined,
  }));
});

describe('a view that opens the next record when the panel closes', () => {
  it('keeps that record open and in the URL', async () => {
    render(
      <RecordPanelProvider collectionSlug="tasks">
        <Queue />
      </RecordPanelProvider>,
    );

    act(() => panel.open(3));
    await waitFor(() => expect(panel.openId).toBe('3'));

    expect(window.location.search).toBe('?record=3');

    act(() => panel.close());
    await act(async () => {});

    expect({ openId: panel.openId, search: window.location.search }).toEqual({
      openId: '7',
      search: '?record=7',
    });
  });
});
