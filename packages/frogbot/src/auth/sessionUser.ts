import {
  type CollectionBeforeOperationHook,
  getLoginOptions,
  type PayloadRequest,
  type SanitizedCollectionConfig,
  type Where,
} from 'payload';

import { frogbotError } from '../errors/catalog.js';
import { currentSessionLease } from './operation.js';
import { userLockKey } from './sessionLock.js';

type UserId = string | number;

async function findUserId({
  req,
  collection,
  where,
}: {
  req: PayloadRequest;
  collection: SanitizedCollectionConfig;
  where: Where;
}): Promise<UserId | undefined> {
  const user = await req.payload.db.findOne<{ id: UserId }>({
    collection: collection.slug,
    req: { ...req, transactionID: undefined },
    select: { id: true },
    where: { and: [where, ...(collection.trash ? [{ deletedAt: { exists: false } }] : [])] },
  });

  return user?.id;
}

const loginName = (value: unknown) =>
  typeof value === 'string' ? value.toLowerCase().trim() : undefined;

/**
 * Takes the lock of the user a login is for. It runs after the collection's own `beforeOperation`
 * hooks, because they can change who signs in, and before Payload reads the user.
 */
export const lockLoginUser: CollectionBeforeOperationHook = async ({
  args,
  collection,
  operation,
  req,
}) => {
  if (operation !== 'login' || !('data' in args) || (await req.transactionID)) return args;
  const lease = currentSessionLease(req, collection.slug);
  if (!lease) return args;

  const data = args.data as { email?: unknown; username?: unknown };
  const { canLoginWithEmail, canLoginWithUsername } = getLoginOptions(
    collection.auth.loginWithUsername,
  );

  const name =
    (canLoginWithUsername && loginName(data.username)) ||
    (canLoginWithEmail && loginName(data.email));

  if (!name) return args;

  const find = () =>
    findUserId({
      req,
      collection,
      where: {
        or: [
          ...(canLoginWithEmail ? [{ email: { equals: name } }] : []),
          ...(canLoginWithUsername ? [{ username: { equals: name } }] : []),
        ],
      },
    });

  const userId = await find();

  await lease.acquire(
    userLockKey({
      req,
      collectionSlug: collection.slug,
      ...(userId === undefined ? { loginName: name } : { userId }),
    }),
  );

  if ((await find()) !== userId) throw frogbotError('kv.lock-held');

  return args;
};

export function resetTokenUser({
  req,
  collection,
  token,
}: {
  req: PayloadRequest;
  collection: SanitizedCollectionConfig;
  token: unknown;
}): Promise<UserId | undefined> {
  if (typeof token !== 'string' || !token) return Promise.resolve(undefined);

  return findUserId({ req, collection, where: { resetPasswordToken: { equals: token } } });
}

export function refreshTokenUser(req: PayloadRequest, refreshToken: unknown): UserId | undefined {
  if (typeof refreshToken !== 'string' || !refreshToken) return req.user?.id;

  try {
    const { userID } = JSON.parse(
      req.payload.decrypt(refreshToken, { secret: req.payload.config.secret }),
    ) as { userID?: unknown };

    return typeof userID === 'string' || typeof userID === 'number' ? userID : undefined;
  } catch {
    return undefined;
  }
}
