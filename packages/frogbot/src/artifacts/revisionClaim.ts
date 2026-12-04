import type { Config as PayloadConfig, UpdateOneArgs } from 'payload';

import {
  ARTIFACT_CLAIM_CONTEXT_KEY,
  type ArtifactClaim,
  CHAT_ARTIFACTS_SLUG,
  versionConflict,
} from './collection.js';
import type { ArtifactDocument } from './types.js';

type DatabaseAdapterResult = PayloadConfig['db'];

function takeClaim(args: UpdateOneArgs): ArtifactClaim | undefined {
  if (args.collection !== CHAT_ARTIFACTS_SLUG || args.id === undefined) return undefined;

  const claims = args.req?.context?.[ARTIFACT_CLAIM_CONTEXT_KEY] as ArtifactClaim[] | undefined;
  const index =
    claims?.findIndex(
      ({ id, base }) => String(id) === String(args.id) && args.data.revision === base + 1,
    ) ?? -1;

  return index === -1 ? undefined : claims?.splice(index, 1)[0];
}

/**
 * Makes an artifact save that names a revision claim it atomically at the database write, after
 * Payload's hooks and validation have passed, so a refused save leaves the artifact unchanged.
 * The claim raises `revision` only where it still equals the base; a lost race throws
 * `artifact.version-conflict`. If the write itself then fails, the claim is put back.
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

        const claimed: unknown = await updateOne.call(this, {
          collection: CHAT_ARTIFACTS_SLUG,
          where: { and: [{ id: { equals: id } }, { revision: { equals: base } }] },
          data: { revision: base + 1 },
          options: { atomic: true },
          req,
        });

        if (!claimed) {
          const latest = (await this.findOne({
            collection: CHAT_ARTIFACTS_SLUG,
            where: { id: { equals: id } },
            req,
          })) as ArtifactDocument | null;

          throw versionConflict(latest ?? undefined);
        }

        try {
          return await updateOne.call(this, updateArgs);
        } catch (error) {
          await updateOne.call(this, {
            collection: CHAT_ARTIFACTS_SLUG,
            where: { and: [{ id: { equals: id } }, { revision: { equals: base + 1 } }] },
            data: { ...original, revision: base },
            options: { atomic: true },
            req,
          });

          throw error;
        }
      };

      return database;
    },
  };
}
