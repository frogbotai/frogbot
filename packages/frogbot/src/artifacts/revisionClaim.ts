import { setTimeout } from 'node:timers/promises';

import type { Config as PayloadConfig, UpdateOneArgs } from 'payload';

import {
  ARTIFACT_CLAIM_CONTEXT_KEY,
  type ArtifactClaim,
  CHAT_ARTIFACTS_SLUG,
  versionConflict,
} from './collection.js';
import type { ArtifactDocument } from './types.js';

type DatabaseAdapterResult = PayloadConfig['db'];

const SETTLE_TRIES = 10;
const SETTLE_STEP_MS = 20;

function takeClaim(args: UpdateOneArgs): ArtifactClaim | undefined {
  if (args.collection !== CHAT_ARTIFACTS_SLUG || args.id === undefined) return undefined;

  const claims = args.req?.context?.[ARTIFACT_CLAIM_CONTEXT_KEY] as ArtifactClaim[] | undefined;
  const index =
    claims?.findIndex(
      ({ id, base }) => String(id) === String(args.id) && args.data.revision === base + 1,
    ) ?? -1;

  return index === -1 ? undefined : claims?.splice(index, 1)[0];
}

function isWriteConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;

  const { code, errorLabels } = error as { code?: unknown; errorLabels?: unknown };

  return (
    code === 112 ||
    (Array.isArray(errorLabels) && errorLabels.includes('TransientTransactionError'))
  );
}

/**
 * Makes an artifact save that names a revision claim it atomically at the database write, after
 * Payload's hooks and validation have passed, so a refused save leaves the artifact unchanged.
 * The claim raises `revision` only where it still equals the base; a lost race throws
 * `artifact.version-conflict`. The claim writes the content too, so a reader never sees the new
 * revision with the old content. If the full write then fails outside a transaction, the claim is
 * put back; inside one, the rollback undoes it. On MongoDB a lost race is a write conflict with
 * another transaction that hasn't committed yet, so the conflict waits up to about a second for
 * that write to commit and reports it.
 */
export function withArtifactRevisionClaims(adapter: DatabaseAdapterResult): DatabaseAdapterResult {
  return {
    ...adapter,
    init(args) {
      const database = adapter.init(args);
      const { updateOne } = database;

      database.updateOne = async function (this: typeof database, updateArgs) {
        const claim = takeClaim(updateArgs);

        if (!claim) return updateOne.call(this, updateArgs);

        const { id, base, original } = claim;
        const req = updateArgs.req;
        const { content, title, updatedBy, updatedAt, suggestions } = updateArgs.data;

        const conflict = async () => {
          const latest = (await this.findOne({
            collection: CHAT_ARTIFACTS_SLUG,
            where: { id: { equals: id } },
            req,
          })) as ArtifactDocument | null;

          return versionConflict(latest ?? undefined);
        };

        const settledConflict = async () => {
          for (let attempt = 1; ; attempt++) {
            const latest = (await this.findOne({
              collection: CHAT_ARTIFACTS_SLUG,
              where: { id: { equals: id } },
            })) as ArtifactDocument | null;

            if (latest?.revision !== base || attempt === SETTLE_TRIES) {
              return versionConflict(latest ?? undefined);
            }

            await setTimeout(SETTLE_STEP_MS * attempt);
          }
        };

        const claimed: unknown = await updateOne
          .call(this, {
            collection: CHAT_ARTIFACTS_SLUG,
            where: { and: [{ id: { equals: id } }, { revision: { equals: base } }] },
            data: { content, title, updatedBy, updatedAt, suggestions, revision: base + 1 },
            options: { atomic: true },
            req,
          })
          .catch(async (error: unknown) => {
            if (isWriteConflict(error)) throw await settledConflict();

            throw error;
          });

        if (!claimed) throw await conflict();

        try {
          return await updateOne.call(this, updateArgs);
        } catch (error) {
          if (!req?.transactionID) {
            await updateOne
              .call(this, {
                collection: CHAT_ARTIFACTS_SLUG,
                where: { and: [{ id: { equals: id } }, { revision: { equals: base + 1 } }] },
                data: { ...original, revision: base },
                options: { atomic: true },
                req,
              })
              .catch((rollbackError: unknown) =>
                req?.payload?.logger.error({
                  err: rollbackError,
                  msg: 'artifact revision rollback failed',
                }),
              );
          }

          throw error;
        }
      };

      return database;
    },
  };
}
