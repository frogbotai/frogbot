import { describe, expect, it } from 'vitest';

import { mapLimit } from '../../../scripts/lib/mapLimit.mjs';

describe('mapLimit', () => {
  it('returns the results in order and never runs more than the limit at once', async () => {
    let running = 0;
    let most = 0;

    const results = await mapLimit([3, 1, 2, 0], 2, async (ticks: number) => {
      most = Math.max(most, ++running);

      for (let tick = 0; tick < ticks; tick++) await Promise.resolve();

      running--;

      return ticks * 10;
    });

    expect(results).toEqual([30, 10, 20, 0]);
    expect(most).toBe(2);
  });

  it('starts no more work after one fails', async () => {
    const started: number[] = [];
    let release = () => {};

    const held = new Promise<void>((resolve) => (release = resolve));

    const run = mapLimit([0, 1, 2, 3], 2, async (item: number) => {
      started.push(item);
      if (item === 0) throw new Error('failed');
      await held;
    });

    await expect(run).rejects.toThrow('failed');

    release();
    await new Promise((resolve) => setImmediate(resolve));

    expect(started).toEqual([0, 1]);
  });
});
