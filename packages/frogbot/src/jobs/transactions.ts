import type { Payload } from 'payload';

import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';

type End = (committed: boolean) => void;

const waiting = new WeakMap<Payload, Map<number | string, End[]>>();

/** Lets `onTransactionEnd` hear when `payload`'s transactions commit or roll back. */
export function trackTransactions({ payload }: { payload: Payload }): void {
  const ends = new Map<number | string, End[]>();

  waiting.set(payload, ends);

  const track = (native: typeof payload.db.commitTransaction, commits: boolean): typeof native => {
    const end = native.bind(payload.db);

    return async (id) => {
      let committed = false;

      try {
        await end(id);
        committed = commits;
      } finally {
        const transactionID = await id;
        const runs = ends.get(transactionID) ?? [];

        ends.delete(transactionID);
        runs.forEach((run) => run(committed));
      }
    };
  };

  payload.db.commitTransaction = track(payload.db.commitTransaction, true);
  payload.db.rollbackTransaction = track(payload.db.rollbackTransaction, false);
}

/** Runs `run` once the transaction has ended, with whether it committed. */
export function onTransactionEnd({
  payload,
  run,
  transactionID,
}: {
  payload: Payload;
  run: End;
  transactionID: number | string;
}): void {
  const ends = waiting.get(payload);

  ends?.set(transactionID, [...(ends.get(transactionID) ?? []), run]);
}

/**
 * Settles once the transaction `req` is in ends: `true` when it committed, `false` when it rolled
 * back. Work that must see the transaction's rows from outside it, such as a turn started inside a
 * collection hook that outlives the hook, waits for it.
 */
export async function transactionEnded(req: FrogBotRequest): Promise<boolean> {
  const { payload, transactionID: id } = toPayloadRequest(req);
  const transactionID = await id;

  if (transactionID === undefined || !waiting.has(payload)) return true;

  return new Promise((run) => onTransactionEnd({ payload, run, transactionID }));
}
