import type { Payload } from 'payload';
import { expect, it } from 'vitest';

import {
  getJobRunContext,
  type JobRunContext,
  withJobRun,
} from '../../../../packages/frogbot/src/jobs/run.js';

it('a run forgets the logs it read when it ends, even while something still holds the run', async () => {
  const held: (JobRunContext | undefined)[] = [];

  const run = withJobRun({
    payload: {} as Payload,
    run: () => {
      const context = getJobRunContext();

      context?.recorded.set('token:1', { entries: [], order: 0, updatedAt: '' });
      held.push(context);

      return Promise.reject(new Error('stopped'));
    },
  });

  await expect(run).rejects.toThrow('stopped');
  expect(held[0]?.recorded.size).toBe(0);
});
