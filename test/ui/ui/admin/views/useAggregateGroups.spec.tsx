import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAggregateGroups } from '../../../../../packages/ui/src/admin/views/List/summary/useAggregateGroups';

const body = { draft: true as const, values: { amount: { sum: 'amount' } } };

describe('useAggregateGroups', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ groups: [{ values: { amount: 5 } }] }), { status: 200 }),
        ),
      ),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('keeps the totals when only the page changes, and totals again after a save', async () => {
    const { result, rerender } = renderHook(
      (props: { page: number; version: string }) =>
        useAggregateGroups({ api: '/api', body, collectionSlug: 'deals', ...props }),
      { initialProps: { page: 1, version: 'a' } },
    );

    await waitFor(() => expect(result.current?.[0]?.values).toEqual({ amount: 5 }));

    expect(fetch).toHaveBeenCalledTimes(1);

    rerender({ page: 2, version: 'b' });
    await Promise.resolve();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result.current?.[0]?.values).toEqual({ amount: 5 });

    rerender({ page: 2, version: 'c' });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });
});
