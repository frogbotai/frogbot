import type { Payload } from 'payload';
import { commitTransaction, createPayloadRequest, initTransaction, killTransaction } from 'payload';

import { attachRegisteredFrogBot } from '../config/attachFrogBot.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import type { BulkResult, DeleteManyArgs, DocID, UpdateManyArgs } from './config/types.js';

type BulkArgs = DeleteManyArgs<string> | UpdateManyArgs<string>;

type RunInPagesProps<TArgs extends BulkArgs> = {
  payload: Payload;
  args: TArgs;
  pageSize: number;
  findIDs: (args: TArgs & { req: FrogBotRequest }) => Promise<DocID[]>;
  run: (args: TArgs) => Promise<BulkResult<unknown>>;
};

/**
 * Runs a where-keyed bulk operation in pages of at most `pageSize` matched ids, each its own Payload operation.
 *
 * Every page shares one transaction: the caller's when `req` carries one, otherwise one this call begins, commits at the
 * end, and rolls back if anything throws. With `disableTransaction`, it opens none, as Payload does.
 *
 * When `findIDs` fails, as it does for a `where` that a `beforeOperation` hook would have rewritten, the operation runs once,
 * unpaged. Without a `where`, it also runs once, so Payload refuses it.
 */
export async function runInPages<TArgs extends BulkArgs>({
  payload,
  args,
  pageSize,
  findIDs,
  run,
}: RunInPagesProps<TArgs>): Promise<BulkResult<unknown>> {
  if (!args.where) return run(args);

  const req = args.req ?? attachRegisteredFrogBot(await createPayloadRequest({ payload }));
  const transactionReq = toPayloadRequest(req);
  const ownsTransaction =
    !args.disableTransaction &&
    !payload.db.bulkOperationsSingleTransaction &&
    (await initTransaction(transactionReq));

  try {
    const ids = await findIDs({ ...args, req }).catch(() => undefined);
    if (!ids) {
      if (ownsTransaction) await killTransaction(transactionReq);

      return await run(args);
    }

    const result =
      ids.length <= pageSize ? await run({ ...args, req }) : await runPages(ids, { ...args, req });

    if (ownsTransaction) await commitTransaction(transactionReq);

    return result;
  } catch (error) {
    if (ownsTransaction) await killTransaction(transactionReq);
    throw error;
  }

  async function runPages(ids: DocID[], pageArgs: TArgs) {
    const limit = 'limit' in pageArgs ? pageArgs.limit : undefined;
    const result: BulkResult<unknown> = { docs: [], errors: [] };

    for (let start = 0; start < ids.length; start += pageSize) {
      const left = limit ? limit - result.docs.length - result.errors.length : undefined;
      if (left !== undefined && left <= 0) break;

      const { docs, errors } = await run({
        ...pageArgs,
        ...(left !== undefined && { limit: left }),
        where: { and: [args.where, { id: { in: ids.slice(start, start + pageSize) } }] },
      });

      result.docs.push(...docs);
      result.errors.push(...errors);
    }

    return result;
  }
}
