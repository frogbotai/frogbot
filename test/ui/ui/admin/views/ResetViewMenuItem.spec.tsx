import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ refine: vi.fn(), refresh: vi.fn() }));

vi.mock('@payloadcms/ui', () => ({
  Button: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
  PopupList: {},
  useConfig: () => ({ config: { routes: { api: '/api' } } }),
  useListQuery: () => ({
    query: { search: 'frog', sort: 'title', where: { title: { equals: 'nope' } } },
    refineListData: mocks.refine,
  }),
  usePathname: () => '/collections/tasks',
  usePreferences: () => ({ syncPreference: vi.fn() }),
  useRouter: () => ({ refresh: mocks.refresh }),
  useSearchParams: () => new URLSearchParams(),
}));

const { ResetViewButton } =
  await import('../../../../../packages/ui/src/admin/views/ResetViewMenuItem.client.js');

const { getGroupsPreferenceKey, onPreferenceReset } =
  await import('../../../../../packages/ui/src/admin/views/preferences.js');

describe('Reset view', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: true })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it("clears everything the list and the URL hold, except the person's search", async () => {
    window.history.replaceState(null, '', '?mode=week&search=frog&where[title][equals]=nope');

    const openGroups = vi.fn();
    const stop = onPreferenceReset(getGroupsPreferenceKey('tasks', 'list'), openGroups);

    render(<ResetViewButton collectionSlug="tasks" resetListPreference viewSlug="list" />);

    fireEvent.click(screen.getByRole('button', { name: 'Reset view' }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());

    stop();

    expect(openGroups).toHaveBeenCalledOnce();
    expect(mocks.refine).toHaveBeenCalledExactlyOnceWith(
      { mode: undefined, sort: undefined, where: undefined },
      false,
    );
    expect(Object.keys(mocks.refine.mock.calls[0]?.[0] as object)).not.toContain('search');
  });
});
