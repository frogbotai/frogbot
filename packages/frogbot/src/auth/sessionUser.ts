import {
  type CollectionBeforeOperationHook,
  getLoginOptions,
  type PayloadRequest,
  type SanitizedCollectionConfig,
  type Where,
} from 'payload';

import { currentSessionLease } from './operation.js';
import { hasUserLocks, userLockKey } from './sessionLock.js';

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
 * Takes the lock of the person whose sessions change, once the collection's own `beforeOperation`
 * hooks have run, because they can change who that is, and before Payload reads the user. A login
 * takes another when the name moved to someone else while it waited.
 */
export const lockSessionUser: CollectionBeforeOperationHook = async (hook) => {
  const { args, collection, operation, req } = hook;
  if (!hasUserLocks(req)) return args;

  if (operation === 'login') {
    await lockLoginUser(hook);

    return args;
  }

  const { data, refreshToken } = args as { data?: { token?: unknown }; refreshToken?: unknown };
  let userId: UserId | undefined;

  if (operation === 'refresh') userId = refreshTokenUser(req, refreshToken);
  else if (operation === 'resetPassword') {
    userId = await resetTokenUser({ req, collection, token: data?.token });
  }

  if (userId === undefined) return args;

  const lease = currentSessionLease(req, collection.slug);
  const key = userLockKey({ req, collectionSlug: collection.slug, userId });
  if (lease && !lease.keys.has(key)) await lease.acquire(key);

  return args;
};

async function lockLoginUser({
  args,
  collection,
  req,
}: Parameters<CollectionBeforeOperationHook>[0]): Promise<void> {
  if (!('data' in args) || (await req.transactionID)) return;
  const lease = currentSessionLease(req, collection.slug);
  if (!lease) return;

  const data = args.data as { email?: unknown; username?: unknown };
  const { canLoginWithEmail, canLoginWithUsername } = getLoginOptions(
    collection.auth.loginWithUsername,
  );

  const name =
    (canLoginWithUsername && loginName(data.username)) ||
    (canLoginWithEmail && loginName(data.email));

  if (!name) return;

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

  let userId = await find();

  for (;;) {
    await lease.acquire(
      userLockKey({
        req,
        collectionSlug: collection.slug,
        ...(userId === undefined ? { loginName: name } : { userId }),
      }),
    );

    const current = await find();
    if (current === userId) return;
    userId = current;
  }
}

export function resetTokenUser({
  req,
  collection,
  token,
}: {
  req: PayloadRequest;
  collection: SanitizedCollectionConfig;
  token: unknown;
}): Promise<UserId | undefined> {
  if (!hasUserLocks(req) || typeof token !== 'string' || !token) return Promise.resolve(undefined);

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
