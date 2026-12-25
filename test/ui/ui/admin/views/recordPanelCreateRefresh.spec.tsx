import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  search: new URLSearchParams(),
}));

vi.mock('@payloadcms/ui', () => ({
  ConfirmationModal: () => null,
  useAuth: () => ({ permissions: { collections: { tasks: { read: true } } } }),
  useConfig: () => ({
    config: { collections: [{ slug: 'tasks' }], routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { panel: { width: 560 } } } },
      fields: [{ name: 'title', type: 'text' }],
      labels: { singular: 'Task' },
      slug: 'tasks',
    }),
  }),
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: vi.fn() }),
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useRouter: () => ({ push: vi.fn(), refresh: mocks.refresh }),
  useSearchParams: () => mocks.search,
  useTranslation: () => ({ i18n: { language: 'en', t: (k: string) => k }, t: (k: string) => k }),
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

const { useLiveRefresh } =
  await import('../../../../../packages/ui/src/admin/views/records/useLiveRefresh.js');

const { whenChangesFree } = await import('../../../../../packages/ui/src/hooks/use-change-hold.js');

let panel: ReturnType<typeof useRecordPanel>;
let refresh: () => void;

function View() {
  panel = useRecordPanel();
  refresh = useLiveRefresh();

  return null;
}

const recordParam = () => new URL(window.location.href).searchParams.get('record');

describe('the record panel’s create form and live refreshes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.refresh.mockReset();
    window.history.replaceState(null, '', '/admin/collections/tasks');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('refreshes the view only after the saved record’s ?record= is in the URL', async () => {
    const seen: (null | string)[] = [];

    mocks.refresh.mockImplementation(() => seen.push(recordParam()));

    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => panel.create());

    expect(panel.state.mode).toBe('create');

    act(() => {
      refresh();
      vi.runAllTimers();
    });

    expect(mocks.refresh).not.toHaveBeenCalled();

    await act(async () => {
      panel.switchTo(15);
      await Promise.resolve();
    });

    expect(seen).toEqual(['15']);

    unmount();
  });

  it('still applies pushed row changes while the create form is open', () => {
    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => panel.create());

    const applied = vi.fn();

    whenChangesFree(applied);

    expect(applied).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('runs the held refresh when the create form closes without a save', async () => {
    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => panel.create());

    act(() => {
      refresh();
      vi.runAllTimers();
    });

    expect(mocks.refresh).not.toHaveBeenCalled();

    await act(async () => {
      panel.close();
      await Promise.resolve();
    });

    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('drops the held refresh when the view goes away with the create form open', async () => {
    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => panel.create());

    act(() => {
      refresh();
      vi.runAllTimers();
    });

    unmount();
    await Promise.resolve();

    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('refreshes right away when the panel is not creating', () => {
    const { unmount } = render(
      <RecordPanelProvider collectionSlug="tasks">
        <View />
      </RecordPanelProvider>,
    );

    act(() => {
      refresh();
      vi.runAllTimers();
    });

    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    unmount();
  });
});
