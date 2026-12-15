import { describe, expect, it, vi } from 'vitest';

import { readBulkResult } from '../../../../../packages/ui/src/admin/views/List/selection/bulkResult.js';
import { keepFailedSelected } from '../../../../../packages/ui/src/admin/views/List/selection/keepFailedSelected.js';

const forbidden = {
  type: 'https://docs.frogbot.ai/errors#auth.forbidden',
  code: 'auth.forbidden',
  title: 'Forbidden',
  status: 403,
  detail: 'You are not allowed to perform this action.',
  docs: 'https://docs.frogbot.ai/access-control/overview',
  retryable: false,
  errors: [{ message: 'You are not allowed to perform this action.' }],
};

describe('readBulkResult', () => {
  it('counts nothing and gives one reason when a Problem refuses the whole request', () => {
    expect(readBulkResult(403, forbidden)).toEqual({
      changedIDs: [],
      failedIDs: [],
      failed: true,
      reasons: ['You are not allowed to perform this action.'],
    });
  });

  it('counts the returned records on success', () => {
    expect(readBulkResult(200, { docs: [{ id: 1 }, { id: 'b' }], errors: [] })).toEqual({
      changedIDs: [1, 'b'],
      failedIDs: [],
      failed: false,
      reasons: [],
    });
  });

  it('separates changed and failed records on a partial success', () => {
    const body = {
      docs: [{ id: 1 }],
      errors: [
        { id: 2, message: 'Locked' },
        { id: 3, message: 'Locked' },
      ],
      message: 'Unable to update 2 out of 3 Pages',
    };

    expect(readBulkResult(400, body)).toEqual({
      changedIDs: [1],
      failedIDs: [2, 3],
      failed: true,
      reasons: ['Unable to update 2 out of 3 Pages', 'Locked'],
    });
  });

  it('reads a body that is not JSON as a failure with no reason', () => {
    expect(readBulkResult(500, null)).toEqual({
      changedIDs: [],
      failedIDs: [],
      failed: true,
      reasons: [],
    });
  });
});

describe('keepFailedSelected', () => {
  const selection = (selectAll: 'allAvailable' | 'allInPage' | 'some') => ({
    selectAll,
    selected: new Map<number | string, boolean>([
      [1, true],
      [2, true],
      [3, false],
    ]),
    setSelection: vi.fn(),
    toggleAll: vi.fn(),
  });

  it('clears the selection when every record changed', () => {
    const current = selection('some');

    keepFailedSelected({ selection: current, changedIDs: [1, 2], failed: false });

    expect(current.toggleAll).toHaveBeenCalledOnce();
    expect(current.setSelection).not.toHaveBeenCalled();
  });

  it('deselects only the changed rows when some failed', () => {
    const current = selection('allInPage');

    keepFailedSelected({ selection: current, changedIDs: [1, 3], failed: true });

    expect(current.setSelection.mock.calls).toEqual([[1]]);
    expect(current.toggleAll).not.toHaveBeenCalled();
  });

  it('clears an across-pages selection, whose failed rows may not be on the page', () => {
    const current = selection('allAvailable');

    keepFailedSelected({ selection: current, changedIDs: [1], failed: true });

    expect(current.toggleAll).toHaveBeenCalledOnce();
  });
});
