import type { Payload } from 'payload';
import { expect, it } from 'vitest';

import {
  getJobRunContext,
  type JobRunContext,
  withJobRun,
} from '../../../../packages/frogbot/src/jobs/run.js';

it('a run forgets the logs it read when it ends, even while something still holds the run', async () => {
  let held: JobRunContext | undefined;

  const run = withJobRun({
    payload: {} as Payload,
    run: () => {
      held = getJobRunContext();
      held?.recorded.set('token:1', { entries: [], order: 0, updatedAt: '' });

      return Promise.reject(new Error('stopped'));
    },
  });

  await expect(run).rejects.toThrow('stopped');
  expect(held?.recorded.size).toBe(0);
});
