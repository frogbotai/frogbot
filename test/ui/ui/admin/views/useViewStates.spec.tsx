import { act, render, renderHook } from '@testing-library/react';
import type { ClientCollectionConfig } from 'payload';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ViewRecordsStatus } from '../../../../../packages/ui/src/admin/views/records/useViewRecords';
import {
  SKELETON_DELAY,
  useViewStates,
} from '../../../../../packages/ui/src/admin/views/states/useViewStates';
import {
  type ViewSlots,
  ViewSlotsContext,
} from '../../../../../packages/ui/src/admin/views/states/ViewSlots';

vi.mock('@payloadcms/ui', () => ({
  useListQuery: () => ({ hasActiveFilters: false, query: {}, refineListData: vi.fn() }),
  useTranslation: () => ({ i18n: { language: 'en' } }),
}));

const collectionConfig = {
  labels: { plural: 'Tasks', singular: 'Task' },
} as unknown as ClientCollectionConfig;

const renderStates = (status: ViewRecordsStatus, slots: ViewSlots = {}) =>
  renderHook(
    ({ status: current }: { status: ViewRecordsStatus }) =>
      useViewStates({
        collectionConfig,
        isEmpty: true,
        records: { data: current === 'ready' ? [] : undefined, retry: vi.fn(), status: current },
        variant: 'block',
      }),
    {
      initialProps: { status },
      wrapper: ({ children }: { children: ReactNode }) => (
        <ViewSlotsContext value={slots}>{children}</ViewSlotsContext>
      ),
    },
  );

describe('useViewStates', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('draws the skeleton after the delay, with nothing over the records', async () => {
    vi.useFakeTimers();

    const { result } = renderStates('loading');

    expect(result.current.loading).toBe(false);

    await act(() => vi.advanceTimersByTimeAsync(SKELETON_DELAY));

    expect(result.current.loading).toBe(true);
    expect(result.current.covering).toBe(false);
    expect(result.current.overlay).toBeUndefined();
  });

  it("shows the view's own Loading in place of the skeleton, covering the records", async () => {
    vi.useFakeTimers();

    const { result } = renderStates('loading', { Loading: <p>Fetching tasks</p> });

    expect(result.current.covering).toBe(true);

    await act(() => vi.advanceTimersByTimeAsync(SKELETON_DELAY));

    expect(result.current.loading).toBe(false);

    const { getByText } = render(<>{result.current.overlay}</>);

    expect(getByText('Fetching tasks')).toBeTruthy();
  });

  it("shows the view's own NoResults once loaded with nothing", () => {
    const { result } = renderStates('ready', { NoResults: <p>Nothing here yet</p> });
    const { getByText } = render(<>{result.current.overlay}</>);

    expect(result.current.covering).toBe(false);
    expect(getByText('Nothing here yet')).toBeTruthy();
  });
});
