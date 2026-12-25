import { renderHook } from '@testing-library/react';
import * as qs from 'qs-esm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  clearRouteCache: vi.fn(),
  replace: vi.fn(),
  selection: {
    selectAll: 'some',
    selected: new Map<number | string, boolean>([
      [1, true],
      [2, true],
    ]),
    setSelection: vi.fn(),
    toggleAll: vi.fn(),
  },
}));

vi.mock('@payloadcms/ui', () => ({
  parseSearchParams: (params: URLSearchParams) => qs.parse(params.toString()),
  useRouteCache: () => ({ clearRouteCache: mocks.clearRouteCache }),
  useRouter: () => ({ replace: mocks.replace }),
  useSelection: () => mocks.selection,
}));

const { useAfterBulkAction } =
  await import('../../../../../packages/ui/src/admin/views/List/selection/useAfterBulkAction');

const settle = (result: { changedIDs: number[]; failed: boolean }) =>
  renderHook(() => useAfterBulkAction()).result.current(result);

describe('useAfterBulkAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.selection.selectAll = 'some';
    window.history.replaceState(null, '', '/admin/collections/tasks?page=3&sort=title');
  });

  it('leaves the selection and the page alone when the request changed nothing', () => {
    settle({ changedIDs: [], failed: true });

    expect(mocks.selection.toggleAll).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.clearRouteCache).not.toHaveBeenCalled();
  });

  it('reloads the page in the address bar with only the failed rows still selected', () => {
    settle({ changedIDs: [1], failed: true });

    expect(mocks.selection.setSelection.mock.calls).toEqual([[1]]);
    expect(mocks.replace).toHaveBeenCalledWith('?page=3&sort=title');
    expect(mocks.clearRouteCache).toHaveBeenCalledOnce();
  });

  it('clears the selection and drops the page after a success', () => {
    settle({ changedIDs: [1, 2], failed: false });

    expect(mocks.selection.toggleAll).toHaveBeenCalledOnce();
    expect(mocks.replace).toHaveBeenCalledWith('?sort=title');
    expect(mocks.clearRouteCache).toHaveBeenCalledOnce();
  });

  it('goes back to the first page when every page was selected', () => {
    mocks.selection.selectAll = 'allAvailable';

    settle({ changedIDs: [1, 2], failed: false });

    expect(mocks.selection.toggleAll).toHaveBeenCalledOnce();
    expect(mocks.replace).toHaveBeenCalledWith('?page=1&sort=title');
    expect(mocks.clearRouteCache).toHaveBeenCalledOnce();
  });
});
