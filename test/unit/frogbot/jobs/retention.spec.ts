import { describe, expect, it, vi } from 'vitest';

import type { Retention } from '../../../../packages/frogbot/src/exports/jobs.js';
import { retentionTask } from '../../../../packages/frogbot/src/exports/jobs.js';

function prune(retention: Retention = { days: 30 }) {
  return retentionTask({ collection: 'events', dateField: 'happenedAt', retention });
}

async function run(frogbot: object): Promise<void> {
  const { handler } = prune();

  if (typeof handler !== 'function') throw new Error('Expected an inline task handler.');

  await handler({ req: { frogbot } } as unknown as Parameters<typeof handler>[0]);
}

describe('retentionTask', () => {
  it('is named after the collection and runs on the frogbot queue at midnight', () => {
    expect(prune()).toMatchObject({
      slug: 'frogbot-prune-events',
      interfaceName: 'TaskFrogBot-prune-events',
      schedule: [{ cron: '0 0 * * *', queue: 'frogbot' }],
    });
  });

  it('keeps a custom cron', () => {
    expect(prune({ days: 30, cron: '0 1 * * *' }).schedule).toEqual([
      { cron: '0 1 * * *', queue: 'frogbot' },
    ]);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects retention.days of %s', (days) => {
    expect(() => prune({ days })).toThrow('[frogbot] retention.days must be a positive integer.');
  });

  it('deletes records older than the cutoff in batches, oldest first', async () => {
    const find = vi
      .fn()
      .mockResolvedValueOnce({ docs: [{ id: 1 }, { id: 2 }] })
      .mockResolvedValueOnce({ docs: [{ id: 3 }] })
      .mockResolvedValueOnce({ docs: [] });

    const remove = vi.fn().mockResolvedValue({ docs: [], errors: [] });

    await run({ find, delete: remove });

    expect(find).toHaveBeenCalledTimes(3);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'events',
        where: { happenedAt: { less_than: expect.any(String) } },
        limit: 100,
        sort: 'happenedAt',
        depth: 0,
        overrideAccess: true,
      }),
    );
    expect(new Set(find.mock.calls.map(([args]) => args.where.happenedAt.less_than)).size).toBe(1);
    expect(remove.mock.calls.map(([args]) => args)).toEqual([
      expect.objectContaining({
        collection: 'events',
        where: { id: { in: [1, 2] } },
        overrideAccess: true,
      }),
      expect.objectContaining({ where: { id: { in: [3] } } }),
    ]);
  });

  it('fails the run when a record cannot be deleted', async () => {
    const find = vi.fn().mockResolvedValue({ docs: [{ id: 1 }] });
    const remove = vi
      .fn()
      .mockResolvedValue({ docs: [], errors: [{ id: 1, message: 'delete refused' }] });

    await expect(run({ find, delete: remove })).rejects.toThrow('delete refused');
    expect(find).toHaveBeenCalledTimes(1);
  });
});
