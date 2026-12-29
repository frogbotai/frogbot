import type { Payload } from 'payload';
import { expect, it, vi } from 'vitest';

import { trackClaims } from '../../../../packages/frogbot/src/jobs/claims.js';
import { stopJobs } from '../../../../packages/frogbot/src/jobs/stop.js';
import {
  trackTransactions,
  transactionEnded,
} from '../../../../packages/frogbot/src/jobs/transactions.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

function tracked() {
  const payload = {
    crons: [],
    db: {
      commitTransaction: vi.fn(() => Promise.resolve()),
      rollbackTransaction: vi.fn(() => Promise.resolve()),
      updateJobs: vi.fn(() => Promise.resolve([])),
    },
  } as unknown as Payload;

  trackTransactions({ payload });
  trackClaims({ payload });

  return payload;
}

async function settles(work: Promise<unknown>): Promise<boolean> {
  const late = new Promise<false>((resolve) => setTimeout(() => resolve(false), 100));

  return Promise.race([work.then(() => true), late]);
}

it.each([null, undefined])(
  'a request whose transaction id is %s is in no transaction',
  async (id) => {
    const payload = tracked();
    const req = { payload, transactionID: Promise.resolve(id) } as unknown as FrogBotRequest;

    expect(await settles(transactionEnded(req))).toBe(true);
  },
);

it.each([null, undefined])(
  'stopping does not wait for a job claimed with the transaction id %s',
  async (id) => {
    const payload = tracked();

    await payload.db.updateJobs({
      data: { processingToken: 'token', processingUntil: new Date().toISOString() },
      req: { transactionID: id } as never,
      where: {},
    });

    expect(await settles(stopJobs({ payload }))).toBe(true);
  },
);
