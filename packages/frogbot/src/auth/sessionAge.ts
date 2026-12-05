import {
  APIError,
  type CollectionAfterRefreshHook,
  type CollectionBeforeOperationHook,
  type CollectionRefreshHook,
  commitTransaction,
  getFieldsToSign,
  jwtSign,
  type PayloadRequest,
  UnauthorizedError,
  type User,
} from 'payload';

import type { AuthConfig } from './types.js';

type SessionAgeArgs = { collection: string; maxSessionAge: number };

type RefreshArguments = Parameters<CollectionRefreshHook>[0]['args'];

export function validateMaxSessionAge({ slug, auth }: { slug: string; auth: AuthConfig }): void {
  const { maxSessionAge, tokenExpiration = 7200, useSessions } = auth;
  if (maxSessionAge === undefined) return;
  const prefix = `[frogbot] Collection '${slug}' auth.maxSessionAge`;

  if (!Number.isInteger(maxSessionAge) || maxSessionAge <= 0) {
    throw new Error(`${prefix} must be a positive whole number of seconds.`);
  }

  if (useSessions === false) {
    throw new Error(`${prefix} needs sessions. Remove useSessions: false or maxSessionAge.`);
  }

  if (maxSessionAge < tokenExpiration) {
    throw new Error(
      `${prefix} (${maxSessionAge}) must be at least tokenExpiration (${tokenExpiration}), so a sign-in's token ends by the cap.`,
    );
  }
}

function sessionId({ refreshToken, req }: RefreshArguments): string | undefined {
  if (!refreshToken) return req.user?._sid;

  try {
    const { sid } = JSON.parse(
      req.payload.decrypt(refreshToken, { secret: req.payload.config.secret }),
    ) as { sid?: unknown };

    return typeof sid === 'string' ? sid : undefined;
  } catch {
    return undefined;
  }
}

function tokenExp(token: unknown): unknown {
  if (typeof token !== 'string') return undefined;

  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as {
      exp?: unknown;
    };

    return claims.exp;
  } catch {
    return undefined;
  }
}

async function capSession({
  req,
  collection,
  maxSessionAge,
  userId,
  sid,
}: SessionAgeArgs & { req: PayloadRequest; userId: string | number; sid: string }) {
  const user = await req.payload.db.findOne<User>({
    collection,
    req,
    select: { sessions: true },
    where: { id: { equals: userId } },
  });

  const sessions = user?.sessions ?? [];
  const session = sessions.find(({ id }) => id === sid);
  const cap = session ? new Date(session.createdAt ?? 0).getTime() + maxSessionAge * 1000 : 0;
  const pastCap = !session || Math.floor(cap / 1000) <= Math.floor(Date.now() / 1000);

  if (!pastCap && new Date(session.expiresAt).getTime() <= cap) return cap;
  if (session && !pastCap) session.expiresAt = new Date(cap);

  if (session) {
    await req.payload.db.updateOne({
      id: userId,
      collection,
      data: {
        sessions: pastCap ? sessions.filter(({ id }) => id !== sid) : sessions,
        updatedAt: null,
      },
      req,
      returning: false,
    });
  }

  if (!pastCap) return cap;
  if (session) await commitTransaction(req);
  throw new UnauthorizedError(req.t);
}

/**
 * Collection hooks that keep every refresh within `auth.maxSessionAge` of sign-in. `check` runs
 * before the collection's own `refresh` hooks and `sign` after them. `guard` runs first in
 * `afterRefresh` and refuses any token, whichever `refresh` hook made it, that outlives the cap.
 */
export function sessionAgeHooks(args: SessionAgeArgs): {
  beforeOperation: CollectionBeforeOperationHook;
  check: CollectionRefreshHook;
  guard: CollectionAfterRefreshHook;
  sign: CollectionRefreshHook;
} {
  const capped = new WeakMap<PayloadRequest, { cap: number; sid: string }>();

  return {
    beforeOperation: ({ args: operationArgs, operation, req }) => {
      if (operation === 'refresh' && !req.user && !operationArgs.refreshToken) {
        throw new UnauthorizedError(req.t);
      }

      return operationArgs;
    },
    check: async ({ args: refreshArgs, user }) => {
      const { req } = refreshArgs;
      const sid = sessionId(refreshArgs);
      if (!sid) throw new UnauthorizedError(req.t);
      capped.set(req, { cap: await capSession({ ...args, req, userId: user.id, sid }), sid });
    },
    guard: ({ exp, req, token }) => {
      const session = capped.get(req);

      if (!session || exp * 1000 > session.cap || tokenExp(token) !== exp) {
        throw new APIError(
          `[frogbot] Collection '${args.collection}': a refresh hook returned a token that outlives auth.maxSessionAge.`,
          500,
        );
      }
    },
    sign: async ({ args: { collection, req }, user }) => {
      const session = capped.get(req);
      if (!session || !req.user) throw new UnauthorizedError(req.t);
      const { tokenExpiration } = collection.config.auth;
      const untilCap = Math.floor(session.cap / 1000) - Math.floor(Date.now() / 1000);
      if (untilCap <= 0) throw new UnauthorizedError(req.t);

      const { exp, token } = await jwtSign({
        fieldsToSign: getFieldsToSign({
          collectionConfig: collection.config,
          email: user.email as string,
          sid: session.sid,
          user: req.user,
        }),
        secret: req.payload.secret,
        tokenExpiration: Math.min(tokenExpiration, untilCap),
      });

      return { exp, refreshedToken: token, setCookie: true, user };
    },
  };
}
