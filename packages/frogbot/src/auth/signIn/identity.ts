import { randomBytes } from 'node:crypto';

import { type AccessResult, executeAccess, ValidationError } from 'payload';
import { z } from 'zod';

import { frogbotError } from '../../errors/catalog.js';
import { toPayloadRequest } from '../../seams/request.js';
import type { FrogBotRequest } from '../../types/request.js';
import { withSessionOperation } from '../operation.js';

const REUSED_TTL = 5 * 60_000;

/** The KV key that marks a user a sign-in reused, so a concurrent sign-in that created and then refused it keeps it. */
export const reusedKey = (collectionSlug: string, id: string | number) =>
  `auth:sign-in-reused:${JSON.stringify([collectionSlug, id])}`;

type SignInIdentity = {
  id: string | number;
  email: string;
  _verified?: boolean;
  deletedAt?: string | null;
};

export async function resolveSignInIdentity({
  req,
  collectionSlug,
  email: accountEmail,
}: {
  req: FrogBotRequest;
  collectionSlug: string;
  email: unknown;
}): Promise<{ id: string | number; created: boolean }> {
  const parsed = z
    .string()
    .trim()
    .pipe(z.email())
    .transform((value) => value.toLowerCase())
    .safeParse(accountEmail);

  if (!parsed.success) throw frogbotError('oauth.account');
  const email = parsed.data;
  const config = await req.frogbot.config._internal.payloadConfig;
  const collection = config.collections.find(({ slug }) => slug === collectionSlug);
  if (!collection?.auth) throw frogbotError('oauth.configuration');

  return withSessionOperation({
    req,
    collectionSlug,
    fn: async ({ signal }) => {
      const find = async () => {
        signal.throwIfAborted();
        const result = await req.frogbot.db.find<SignInIdentity>({
          collection: collectionSlug,
          limit: 2,
          pagination: false,
          req: toPayloadRequest(req),
          where: {
            and: [
              { email: { equals: email } },
              ...(collection.trash ? [{ deletedAt: { exists: false } }] : []),
            ],
          },
        });

        signal.throwIfAborted();
        if (result.docs.length > 1) throw frogbotError('oauth.account');
        const user = result.docs[0];
        if (
          user &&
          (user.email !== email ||
            user.deletedAt ||
            (collection.auth.verify && user._verified !== true))
        ) {
          throw frogbotError('oauth.account');
        }

        return user;
      };

      const reused = async (id: string | number) => {
        await req.frogbot.kv.set(reusedKey(collectionSlug, id), true, { ttl: REUSED_TTL });

        return { id, created: false };
      };

      const existing = await find();
      if (existing) return reused(existing.id);

      signal.throwIfAborted();
      const payloadReq = toPayloadRequest(req);
      const first = !(
        await req.frogbot.db.find({
          collection: collectionSlug,
          limit: 1,
          pagination: false,
          req: payloadReq,
        })
      ).docs.length;

      if (!first) {
        const user = payloadReq.user;
        payloadReq.user = null;
        let allowed: AccessResult;
        try {
          allowed = await executeAccess(
            { slug: collectionSlug, data: { email }, disableErrors: true, req: payloadReq },
            collection.access.create,
          );
        } finally {
          payloadReq.user = user;
        }

        if (!allowed) throw frogbotError('oauth.sign-up');
      }

      let createdId: string | number | undefined;
      try {
        signal.throwIfAborted();
        const created = await req.frogbot.create({
          collection: collectionSlug,
          data: {
            email,
            password: randomBytes(32).toString('base64url'),
            ...(collection.auth.verify ? { _verified: true } : {}),
          },
          disableVerificationEmail: true,
          overrideAccess: true,
          depth: 0,
          req,
        });

        createdId = created.id;
        await req.frogbot.kv.delete(reusedKey(collectionSlug, created.id));
      } catch (error) {
        if (
          !(error instanceof ValidationError) ||
          !error.data?.errors.length ||
          !error.data.errors.every(
            ({ path, message }) =>
              path === 'email' &&
              [
                req.t('error:valueMustBeUnique'),
                req.t('error:userEmailAlreadyRegistered'),
              ].includes(message),
          )
        ) {
          throw error;
        }
      }

      const user = await find();
      if (!user || (createdId !== undefined && user.id !== createdId)) {
        throw frogbotError('oauth.account');
      }

      return user.id === createdId ? { id: user.id, created: true } : reused(user.id);
    },
  });
}
