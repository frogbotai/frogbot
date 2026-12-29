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

  it.each([0, -1, 1.5, Number.NaN, 36_501, 1e9])('rejects retention.days of %s', (days) => {
    expect(() => prune({ days })).toThrow(
      '[frogbot] retention.days must be a whole number from 1 to 36500.',
    );
  });

  it('deletes records older than the cutoff in batches, oldest first, in the trash or not', async () => {
    const find = vi
      .fn()
      .mockResolvedValueOnce({ docs: [{ id: 1 }, { id: 2 }] })
      .mockResolvedValueOnce({ docs: [{ id: 3 }] })
      .mockResolvedValue({ docs: [], totalDocs: 0 });

    const remove = vi.fn(({ where }: { where: { id: { in: number[] } } }) =>
      Promise.resolve({ docs: where.id.in.map((id) => ({ id })), errors: [] }),
    );

    await run({ find, delete: remove });

    expect(find).toHaveBeenCalledTimes(4);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'events',
        where: { happenedAt: { less_than: expect.any(String) }, id: { not_in: [] } },
        trash: true,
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
        trash: true,
        overrideAccess: true,
      }),
      expect.objectContaining({ where: { id: { in: [3] } } }),
    ]);
  });

  it('carries on past a record that cannot be deleted, then fails the run', async () => {
    const old = new Set([1, 2, 3]);

    const find = vi.fn(({ where }: { where: { id: { not_in: number[] } } }) => {
      const left = [...old].filter((id) => !where.id.not_in.includes(id));

      return Promise.resolve({
        docs: left.slice(0, 2).map((id) => ({ id })),
        totalDocs: left.length,
      });
    });

    const remove = vi.fn(({ where }: { where: { id: { in: number[] } } }) => {
      const removed = where.id.in.filter((id) => id !== 1);

      for (const id of removed) old.delete(id);

      return Promise.resolve({
        docs: removed.map((id) => ({ id })),
        errors: where.id.in.includes(1) ? [{ id: 1, message: 'delete refused' }] : [],
      });
    });

    await expect(run({ find, delete: remove })).rejects.toThrow(
      '[frogbot] Could not delete 1 old events records: delete refused',
    );
    expect([...old]).toEqual([1]);
  });
});
