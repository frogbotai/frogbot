import {
  type AuthenticatedUser,
  AuthenticationError,
  checkLoginPermission,
  getFieldsToSign,
  jwtSign,
  resetLoginAttempts,
  UnverifiedEmail,
  type User,
} from 'payload';
import { addSessionToUser } from 'payload/shared';

import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import {
  hasSessionTransaction,
  inSessionTransaction,
  revokeIssuedSession,
  withSessionOperation,
} from './operation.js';
import { userLockKey } from './sessionLock.js';
import { signInStrategyName } from './signIn/strategy.js';

type SessionIssueArgs = {
  req: FrogBotRequest;
  collectionSlug: string;
  userId: string | number;
};

type SessionIssueResult = { user: AuthenticatedUser; token: string; exp: number };

export async function issueSession({
  req,
  collectionSlug,
  userId,
}: SessionIssueArgs): Promise<SessionIssueResult> {
  const payloadReq = toPayloadRequest(req);
  const { payload } = payloadReq;
  const collectionConfig = payload.collections[collectionSlug]?.config;
  if (!collectionConfig?.auth) throw new AuthenticationError(payloadReq.t);

  const { auth, hooks } = collectionConfig;
  const dbReq = {
    ...payloadReq,
    transactionID: hasSessionTransaction({ req, collectionSlug })
      ? payloadReq.transactionID
      : undefined,
  };

  let sid: string | undefined;
  let writeAttempted = false;
  let subjectId = userId;

  const writeSessions = ({ sessions, signal }: { sessions: unknown; signal: AbortSignal }) =>
    inSessionTransaction({
      req: dbReq,
      signal,
      work: async () => {
        writeAttempted = true;

        return payload.db.updateOne({
          id: subjectId,
          collection: collectionSlug,
          data: { sessions, updatedAt: null },
          req: dbReq,
          returning: false,
        });
      },
    });

  const revoke = async (signal: AbortSignal) => {
    signal.throwIfAborted();
    if (!sid) return;
    await revokeIssuedSession({ req: payloadReq, collectionSlug, userId: subjectId, sid, signal });
    signal.throwIfAborted();
    sid = undefined;
  };

  return withSessionOperation({
    req,
    collectionSlug,
    keys: [userLockKey({ req: payloadReq, collectionSlug, userId })],
    fn: async ({ signal, cleanups }) => {
      cleanups.add(revoke);
      signal.throwIfAborted();

      const authoritative = await payload.db.findOne<User>({
        collection: collectionSlug,
        req: dbReq,
        where: {
          and: [
            { id: { equals: userId } },
            ...(collectionConfig.trash ? [{ deletedAt: { exists: false } }] : []),
          ],
        },
      });

      signal.throwIfAborted();
      if (!authoritative) throw new AuthenticationError(payloadReq.t);
      checkLoginPermission({ req: payloadReq, user: authoritative });
      if (auth.verify && authoritative._verified === false) {
        throw new UnverifiedEmail({ t: payloadReq.t });
      }

      subjectId = authoritative.id;
      const email = authoritative.email;
      if (typeof email !== 'string' || !email) throw new AuthenticationError(payloadReq.t);
      const identify = (user: User): AuthenticatedUser => ({
        ...user,
        id: subjectId,
        email,
        collection: collectionSlug,
        _strategy: auth.disableLocalStrategy ? signInStrategyName(collectionSlug) : 'local-jwt',
      });

      const sessionUser = {
        id: subjectId,
        sessions: structuredClone(authoritative.sessions ?? []),
      } as User;

      const previousSids = new Set(sessionUser.sessions?.map((session) => session.id));
      const sessionPayload = Object.create(payload) as typeof payload;
      sessionPayload.db = Object.create(payload.db) as typeof payload.db;

      sessionPayload.db.updateOne = ({ data }) =>
        writeSessions({ sessions: data.sessions, signal });

      try {
        await addSessionToUser({
          collectionConfig,
          payload: sessionPayload,
          req: dbReq,
          user: sessionUser,
        });
      } finally {
        if (writeAttempted) {
          sid = sessionUser.sessions?.find((session) => !previousSids.has(session.id))?.id;
        }
      }

      signal.throwIfAborted();

      if (auth.maxLoginAttempts > 0) {
        await resetLoginAttempts({
          collection: collectionConfig,
          doc: authoritative,
          payload,
          req: dbReq,
        });

        signal.throwIfAborted();
      }

      let user = identify({ ...authoritative, sessions: sessionUser.sessions });

      for (const hook of hooks.beforeLogin) {
        user = identify(
          (await hook({
            collection: collectionConfig,
            context: payloadReq.context,
            req: payloadReq,
            user,
          })) || user,
        );

        signal.throwIfAborted();
      }

      const { token, exp } = await jwtSign({
        fieldsToSign: getFieldsToSign({ collectionConfig, email, user, sid }),
        secret: payload.secret,
        tokenExpiration: auth.tokenExpiration,
      });

      signal.throwIfAborted();
      payloadReq.user = user;

      for (const hook of hooks.afterLogin) {
        user = identify(
          (await hook({
            collection: collectionConfig,
            context: payloadReq.context,
            req: payloadReq,
            token,
            user,
          })) || user,
        );

        signal.throwIfAborted();
        payloadReq.user = user;
      }

      for (const field of [
        'hash',
        'salt',
        'password',
        'resetPasswordToken',
        'resetPasswordExpiration',
        'resetPasswordRequestedAt',
        '_verificationToken',
        'sessions',
        'loginAttempts',
        'lockUntil',
      ]) {
        Reflect.deleteProperty(user, field);
      }

      payloadReq.user = user;

      return { user, token, exp };
    },
  });
}
