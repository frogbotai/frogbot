import type { Payload } from 'payload';

import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { getJobRunContext, isJobClaim } from './run.js';
import { dropLeases, holdLease, isStopping, trackClaim, trackJobs } from './stop.js';
import { onTransactionEnd } from './transactions.js';

const endings = new WeakMap<Payload, Map<number | string, ((committed: boolean) => void)[]>>();

/**
 * Settles once the transaction `req` is in ends: `true` when it committed, `false` when it rolled
 * back. Work that must see the transaction's rows from outside it, such as a turn started inside a
 * collection hook that outlives the hook, waits for it.
 */
export async function transactionEnded(req: FrogBotRequest): Promise<boolean> {
  const payloadReq = toPayloadRequest(req);
  const transactionID = await payloadReq.transactionID;
  const waiting = endings.get(payloadReq.payload);

  if (transactionID === undefined || !waiting) return true;

  return new Promise((resolve) => {
    waiting.set(transactionID, [...(waiting.get(transactionID) ?? []), resolve]);
  });
}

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
  const waiters = new Map<number | string, ((committed: boolean) => void)[]>();

  endings.set(payload, waiters);

  const endTransaction = (
    end: typeof payload.db.commitTransaction,
    committing: boolean,
  ): typeof end => {
    const nativeEnd = end.bind(payload.db);

    return async (id) => {
      let committed = false;

      try {
        const result = await nativeEnd(id);

        committed = committing;

        return result;
      } finally {
        const key = await id;

        for (const resolve of transactions.get(key) ?? []) resolve();

        for (const resolve of waiters.get(key) ?? []) resolve(committed);

        transactions.delete(key);
        waiters.delete(key);
      }
    };
  };

  payload.db.commitTransaction = endTransaction(payload.db.commitTransaction, true);
  payload.db.rollbackTransaction = endTransaction(payload.db.rollbackTransaction, false);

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
        : new Promise<boolean>((run) => onTransactionEnd({ payload, run, transactionID }));

    const claim = (async () => {
      const claimed = await nativeUpdateJobs(args);

      if (!isStopping(payload)) return claimed;

      await release([token], args.req);
      dropLeases({ payload, tokens: [token] });

      return unclaimed;
    })();

    trackClaim({ payload, settled: ended ? Promise.all([claim, ended]) : claim });

    void Promise.all([claim, ended]).then(
      ([claimed, committed = true]) => context?.onClaim?.(committed && Boolean(claimed?.length)),
      () => undefined,
    );

    return claim;
  };
}
