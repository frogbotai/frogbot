import {
  type CollectionAfterOperationHook,
  type CollectionBeforeOperationHook,
  commitTransaction,
  jwtSign,
  type PayloadRequest,
  UnauthorizedError,
  type User,
} from 'payload';

import type { AuthConfig } from './types.js';

type SessionAgeArgs = { collection: string; maxSessionAge: number };

type TokenClaims = Record<string, unknown> & { exp?: number; id?: unknown; sid?: unknown };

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

async function liveSession({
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

  if (!session || Date.now() >= cap) {
    if (session) {
      await req.payload.db.updateOne({
        id: userId,
        collection,
        data: { sessions: sessions.filter(({ id }) => id !== sid), updatedAt: null },
        req,
        returning: false,
      });

      await commitTransaction(req);
    }

    throw new UnauthorizedError(req.t);
  }

  return { sessions, session, cap };
}

function readClaims(token: string): TokenClaims {
  try {
    return JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString(),
    ) as TokenClaims;
  } catch {
    return {};
  }
}

/** Collection hooks that keep every refresh path within `auth.maxSessionAge` of sign-in. */
export function sessionAgeHooks(args: SessionAgeArgs): {
  beforeOperation: CollectionBeforeOperationHook;
  afterOperation: CollectionAfterOperationHook;
} {
  return {
    beforeOperation: async ({ args: operationArgs, operation, req }) => {
      const user = req.user;
      if (operation === 'refresh' && user?.collection === args.collection && user._sid) {
        await liveSession({ ...args, req, userId: user.id, sid: user._sid });
      }

      return operationArgs;
    },
    afterOperation: async ({ operation, req, result }) => {
      if (operation !== 'refresh') return result;
      const { exp, iat: _iat, ...fieldsToSign } = readClaims(result.refreshedToken);
      const { id: userId, sid } = fieldsToSign;
      if (typeof sid !== 'string' || (typeof userId !== 'string' && typeof userId !== 'number')) {
        throw new UnauthorizedError(req.t);
      }

      const { sessions, session, cap } = await liveSession({ ...args, req, userId, sid });

      if (new Date(session.expiresAt).getTime() > cap) {
        session.expiresAt = new Date(cap);

        await req.payload.db.updateOne({
          id: userId,
          collection: args.collection,
          data: { sessions, updatedAt: null },
          req,
          returning: false,
        });
      }

      if (exp === undefined || exp * 1000 <= cap) return result;
      const now = Math.floor(Date.now() / 1000);
      const signed = await jwtSign({
        fieldsToSign,
        secret: req.payload.secret,
        tokenExpiration: Math.floor(cap / 1000) - now,
      });

      return { ...result, exp: signed.exp, refreshedToken: signed.token };
    },
  };
}
