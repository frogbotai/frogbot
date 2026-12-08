import { describe, expect, it } from 'vitest';

import { overlaps } from '../../../../../packages/ui/src/admin/views/records/useRangeRecords.js';
import {
  describeLoadError,
  getEmptyReason,
} from '../../../../../packages/ui/src/admin/views/states/ViewStates.js';

describe('getEmptyReason', () => {
  it('says search first, then filters, then the range, then nothing yet', () => {
    expect(getEmptyReason({ hasFilters: true, ranged: true, search: 'xyz' })).toBe('search');
    expect(getEmptyReason({ hasFilters: true, ranged: true, search: '  ' })).toBe('filters');
    expect(getEmptyReason({ hasFilters: false, ranged: true })).toBe('range');
    expect(getEmptyReason({ hasFilters: false })).toBe('none');
  });
});

describe('describeLoadError', () => {
  it("shows the server's short message, else a next step", () => {
    expect(describeLoadError(new Error('Something went wrong.'))).toBe('Something went wrong.');
    expect(describeLoadError(new TypeError('Failed to fetch'))).toBe(
      'Check your connection and try again.',
    );
    expect(describeLoadError(new Error('<html>502</html>'))).toBe(
      'Check your connection and try again.',
    );
  });
});

describe('overlaps', () => {
  const range = {
    end: '2026-09-13T07:00:00.000Z',
    key: 'week',
    start: '2026-09-06T07:00:00.000Z',
  };

  it('keeps rows that touch the range and drops the rest', () => {
    expect(overlaps({ start: '2026-09-08T16:00:00.000Z' }, range)).toBe(true);
    expect(
      overlaps({ end: '2026-09-07T00:00:00.000Z', start: '2026-09-01T00:00:00.000Z' }, range),
    ).toBe(true);
    expect(overlaps({ start: '2026-09-14T00:00:00.000Z' }, range)).toBe(false);
    expect(overlaps({ start: '2026-09-01T00:00:00.000Z' }, range)).toBe(false);
    expect(overlaps({}, range)).toBe(false);
  });
});
