import type { Payload } from 'payload';

import { getJobRunContext, isJobClaim } from './run.js';
import { dropLeases, holdLease, isStopping, trackClaim, trackJobs } from './stop.js';

/** Tracks the job leases `payload` claims, so a stopping server gives them back and claims no more. */
export function trackClaims({ payload }: { payload: Payload }): void {
  const nativeUpdateJobs = payload.db.updateJobs.bind(payload.db);

  const release = (tokens: string[], req?: Parameters<typeof nativeUpdateJobs>[0]['req']) =>
    nativeUpdateJobs({
      data: { processingToken: null, processingUntil: null },
      req,
      returning: false,
      where: { processingToken: { in: tokens } },
    });

  trackJobs({ payload, release });

  const transactions = new Map<number | string, (() => void)[]>();

  const endTransaction = (end: typeof payload.db.commitTransaction): typeof end => {
    const nativeEnd = end.bind(payload.db);

    return async (id) => {
      try {
        return await nativeEnd(id);
      } finally {
        const key = await id;

        for (const resolve of transactions.get(key) ?? []) resolve();

        transactions.delete(key);
      }
    };
  };

  payload.db.commitTransaction = endTransaction(payload.db.commitTransaction);
  payload.db.rollbackTransaction = endTransaction(payload.db.rollbackTransaction);

  payload.db.updateJobs = async (args) => {
    if (!isJobClaim(args.data)) return nativeUpdateJobs(args);

    const context = getJobRunContext();
    const token = args.data.processingToken;
    const unclaimed = args.returning === false ? null : [];

    if (isStopping(payload)) return unclaimed;

    if (context?.payload === payload) context.tokens.add(token);

    holdLease({ payload, token });

    const transactionID = await args.req?.transactionID;
    const ended =
      transactionID === undefined
        ? undefined
        : new Promise<void>((resolve) => {
            transactions.set(transactionID, [...(transactions.get(transactionID) ?? []), resolve]);
          });

    const claim = (async () => {
      const claimed = await nativeUpdateJobs(args);

      if (!isStopping(payload)) return claimed;

      await release([token], args.req);
      dropLeases({ payload, tokens: [token] });

      return unclaimed;
    })();

    trackClaim({ payload, settled: ended ? Promise.all([claim, ended]) : claim });

    return claim;
  };
}
