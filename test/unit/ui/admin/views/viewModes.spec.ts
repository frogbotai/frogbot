import { describe, expect, it } from 'vitest';

import {
  pickModes,
  resolveViewMode,
} from '../../../../../packages/ui/src/admin/views/viewModes.js';

describe('view modes', () => {
  it('opens in the mode from the URL, then the preference, then the default, then the first', () => {
    const modes = ['day', 'week', 'month'];

    expect(
      resolveViewMode({
        defaultMode: 'day',
        modes,
        preferenceMode: 'month',
        queryMode: 'week',
      }),
    ).toBe('week');
    expect(resolveViewMode({ defaultMode: 'day', modes, preferenceMode: 'month' })).toBe('month');
    expect(resolveViewMode({ defaultMode: 'week', modes })).toBe('week');
    expect(resolveViewMode({ modes })).toBe('day');
    expect(resolveViewMode({ modes, preferenceMode: 'quarter', queryMode: 'year' })).toBe('day');
  });

  it('keeps only valid modes from a config that only warned in production', () => {
    const fallback = ['week', 'month', 'day'] as const;

    expect(pickModes('week', fallback)).toEqual(['week', 'month', 'day']);
    expect(pickModes(['quarter', 'day', 'day'], fallback)).toEqual(['day']);
    expect(pickModes(['quarter'], fallback)).toEqual(['week', 'month', 'day']);
    expect(pickModes(undefined, fallback)).toEqual(['week', 'month', 'day']);
    expect(pickModes(['month', 'week'], fallback)).toEqual(['month', 'week']);
  });
});
