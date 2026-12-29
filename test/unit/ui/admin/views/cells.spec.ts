import { describe, expect, it } from 'vitest';

import { rangePatch } from '../../../../../packages/ui/src/admin/views/cells.js';

const range = { end: '2026-06-19', start: '2026-06-17' };

describe('rangePatch', () => {
  it('keeps a start and end that sit in one group together', () => {
    expect(rangePatch({ end: 'schedule.end', start: 'schedule.start' }, range)).toEqual({
      schedule: { end: '2026-06-19', start: '2026-06-17' },
    });
  });

  it('leaves the end out when the view has no end field', () => {
    expect(rangePatch({ start: 'start' }, range)).toEqual({ start: '2026-06-17' });
  });

  it('leaves out a side with no value, and keeps null, which clears a date', () => {
    const fields = { end: 'end', start: 'start' };

    expect(rangePatch(fields, { end: undefined, start: '2026-06-17' })).toEqual({
      start: '2026-06-17',
    });

    expect(rangePatch(fields, { end: '2026-06-19' })).toEqual({ end: '2026-06-19' });
    expect(rangePatch(fields, { end: null, start: null })).toEqual({ end: null, start: null });
  });
});
