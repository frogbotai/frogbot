import type { TypeWithID } from 'payload';

import { requireReturnTo } from '../../connections/oauth/state.js';
import { parseSignInClaims } from '../../pieces/claims.js';
import type { SignInClaims } from '../../pieces/types.js';
import { toPayloadRequest } from '../../seams/request.js';
import type { FrogBotRequest } from '../../types/request.js';
import { withSessionOperation } from '../operation.js';
import { collectionLockKey, userLockKey } from '../sessionLock.js';
import { finishSignIn } from './finish.js';
import { resolveSignInIdentity, reusedKey } from './identity.js';
import { isSignInCollection } from './isSignInCollection.js';

/** Arguments for `completeSignIn`. The collection must have `auth.signIn` or be marked with `enableSignIn`. */
export type CompleteSignInArgs = {
  req: FrogBotRequest;
  collectionSlug: string;
  /** The sign-in method's slug, passed to `beforeSignIn` hooks and set on `req.context.signIn`. */
  method: string;
  /** The email the identity provider vouched for. It is normalized, then matched or used to create the user under the collection's `access.create`. */
  email: unknown;
  /**
   * Provider claims for `beforeSignIn` hooks, such as `groups`. Checked before a user is resolved,
   * frozen, and never stored. Defaults to `{}`.
   */
  claims?: SignInClaims;
  /** A path on the server's origin; anything else throws before a user is resolved. */
  returnTo: string;
  /** Headers added to the response, whether a `beforeSignIn` hook pauses or sign-in finishes, such as a `set-cookie` that clears the method's own cookie. */
  headers?: Headers;
  /** Runs on the resolved user, read with `overrideAccess`, before `beforeSignIn` hooks. Throw to refuse sign-in; a user this call created is then deleted. */
  verifyUser?: (args: { req: FrogBotRequest; user: TypeWithID }) => void | Promise<void>;
};

function withHeaders(response: Response, headers: Headers): Response {
  const answer = new Headers(response.headers);

  headers.forEach((value, key) => {
    if (key !== 'set-cookie' && !answer.has(key)) answer.set(key, value);
  });

  for (const cookie of headers.getSetCookie()) answer.append('set-cookie', cookie);

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: answer,
  });
}

async function discardUser({
  req,
  collectionSlug,
  userId,
}: {
  req: FrogBotRequest;
  collectionSlug: string;
  userId: string | number;
}): Promise<void> {
  try {
    await withSessionOperation({
      req,
      collectionSlug,
      keys: [
        collectionLockKey(collectionSlug),
        userLockKey({ req: toPayloadRequest(req), collectionSlug, userId }),
      ],
      fn: async () => {
        if (await req.frogbot.kv.get(reusedKey(collectionSlug, userId))) return;

        await req.frogbot.delete({
          collection: collectionSlug,
          id: userId,
          overrideAccess: true,
          req,
        });
      },
    });
  } catch (error) {
    req.frogbot.logger.error({
      err: error,
      msg: `[frogbot] Could not delete refused user ${userId}.`,
    });
  }
}

/**
 * Signs in the person an identity provider vouched for: resolves or creates the user by email,
 * runs `verifyUser`, then the collection's `beforeSignIn` hooks until one answers, and otherwise
 * issues the session with `finishSignIn`. Every sign-in method ends with it, so none can skip a
 * `beforeSignIn` hook such as two-factor.
 */
export async function completeSignIn({
  req,
  collectionSlug,
  method,
  email,
  claims: sent,
  returnTo: requested,
  headers = new Headers(),
  verifyUser,
}: CompleteSignInArgs): Promise<Response> {
  const config = await req.frogbot.config._internal.payloadConfig;
  const collection = config.collections.find(({ slug }) => slug === collectionSlug);
  if (!collection || !isSignInCollection(collection)) {
    throw new Error(
      `[frogbot] Collection '${collectionSlug}' takes no sign-in. Mark it with enableSignIn.`,
    );
  }

  const claims = parseSignInClaims(sent, { method, req });
  const returnTo = requireReturnTo(requested, config.serverURL || new URL(req.url!).origin);
  const { id: userId, created } = await resolveSignInIdentity({ req, collectionSlug, email });
  const hooks =
    req.frogbot.config.collections.find(({ slug }) => slug === collectionSlug)?.beforeSignIn ?? [];

  if (verifyUser || hooks.length) {
    try {
      const user = await req.frogbot.findByID({
        collection: collectionSlug,
        id: userId,
        overrideAccess: true,
        showHiddenFields: true,
        depth: 0,
        req,
      });

      await verifyUser?.({ req, user });

      for (const hook of hooks) {
        const response = await hook({
          collection,
          context: req.context,
          req,
          user,
          method,
          returnTo,
          claims,
        });

        if (response) return withHeaders(response, headers);
      }
    } catch (error) {
      if (created) await discardUser({ req, collectionSlug, userId });

      throw error;
    }
  }

  return finishSignIn({ req, collectionSlug, userId, method, returnTo, headers });
}
