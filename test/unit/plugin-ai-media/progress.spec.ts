import { describe, expect, it } from 'vitest';

import { progressAt } from '../../../packages/plugins/plugin-ai-media/src/client/progress.js';

describe('progressAt', () => {
  it.each([
    [0, 3],
    [4_500, 25],
    [24_750, 58],
    [38_250, 88],
    [45_000, 90],
  ])('shows %i ms as %i%%', (elapsed, expected) => {
    expect(progressAt(elapsed)).toBe(expected);
  });

  it('creeps toward 99 after 45 seconds and never reaches 100', () => {
    expect(progressAt(90_000)).toBeGreaterThan(95);
    expect(progressAt(10 * 60_000)).toBe(99);
  });

  it('never goes back', () => {
    const values = Array.from({ length: 240 }, (_, index) => progressAt(index * 500));

    expect(values).toEqual([...values].sort((a, b) => a - b));
  });
});
