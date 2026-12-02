import { isDeepStrictEqual } from 'node:util';

import {
  type CollectionBeforeValidateHook,
  frogbotError,
  type FrogBotRequest,
  type Where,
} from 'frogbot';

import { apiKeyError } from '../errors.js';
import { apiKeyStrategyName, expiryTime, isExpiredKey, signInRequired } from '../strategy.js';
import { createApiKeyToken, getApiKeyPrefix, hashApiKeyToken } from './token.js';

export type MintApiKeyOptions = {
  req: FrogBotRequest;
  collectionSlug: string;
  tokenPrefix: string;
  name: string;
  /**
   * Values for fields other plugins add to the keys collection. They're written with access
   * overridden, so their validation and hooks run but their field access doesn't. A key minted by a
   * key takes its parent's values for them instead.
   */
  data?: Record<string, unknown>;
  /**
   * When the key stops working, as an ISO date in the future. Omitted or `null`, it never expires.
   * A key minted by a key expires no later than its parent.
   */
  expiresAt?: string | null;
};

export type RevokeApiKeyOptions = {
  req: FrogBotRequest;
  collectionSlug: string;
  id: string;
  anyOwner?: boolean;
  /**
   * Also revoke every key this key minted, down the whole `mintedBy` tree. Defaults to `true`;
   * `false` revokes only this key and leaves the keys it made working.
   */
  cascade?: boolean;
};

type KeyDocument = Record<string, unknown>;

type KeyID = string | number;

export function isApiKeyRequest(req: FrogBotRequest): boolean {
  return (req.user as { _strategy?: unknown } | null | undefined)?._strategy === apiKeyStrategyName;
}

/** True when the request is a signed-in session, or an API key with `canMint`. */
export function canMintKeys(req: FrogBotRequest): boolean {
  if (!isApiKeyRequest(req)) return true;

  return (req.user as { apiKey?: { canMint?: unknown } }).apiKey?.canMint === true;
}

const keyID = (value: unknown): KeyID | null =>
  typeof value === 'string' || typeof value === 'number' ? value : null;

function requestKey(req: FrogBotRequest) {
  return isApiKeyRequest(req) ? keyID((req.user as { apiKeyId?: unknown }).apiKeyId) : null;
}

function keyNotFound(req: FrogBotRequest) {
  return apiKeyError(
    'api-keys.not-found',
    isApiKeyRequest(req)
      ? 'A key can revoke or rotate only itself and the keys it minted. Sign in to manage this key.'
      : undefined,
  );
}

/** The 403 for an API key that tried to mint or rotate keys without `canMint`. */
export function sessionRequired() {
  return apiKeyError('api-keys.session-required');
}

function requireMinter(req: FrogBotRequest) {
  const owner = req.user?.id;
  if (owner === undefined) throw signInRequired(req);
  if (!canMintKeys(req)) throw sessionRequired();

  return { owner, mintedBy: requestKey(req) };
}

const ownFields = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'name',
  'owner',
  'prefix',
  'tokenHash',
  'lastUsedAt',
  'revokedAt',
  'expiresAt',
  'canMint',
  'mintedBy',
  'totalCostUSD',
  'actions',
]);

function foreignData(data: Record<string, unknown> | undefined): Record<string, unknown> {
  return Object.fromEntries(Object.entries(data ?? {}).filter(([key]) => !ownFields.has(key)));
}

type InheritField = {
  name: string;
  type: string;
  virtual?: unknown;
  custom?: Record<string, unknown>;
};

const inherits = ({ name, type, virtual, custom }: InheritField) =>
  !ownFields.has(name) &&
  type !== 'ui' &&
  type !== 'join' &&
  !virtual &&
  (custom?.['plugin-api-keys'] as { inherit?: unknown } | undefined)?.inherit !== false;

const keyName = (key: KeyDocument) =>
  `API key "${typeof key.name === 'string' ? key.name : String(key.id)}"`;

/**
 * Keeps keys inside the fields other plugins add to the keys collection: a key minted by a key
 * takes its parent's values, and a request made with a key can't change them on any key. A field
 * that sets `custom['plugin-api-keys'].inherit` to `false` is left to the plugin that adds it.
 */
export const keyScopeBeforeValidate: CollectionBeforeValidateHook = ({
  collection,
  data,
  operation,
  originalDoc,
  req,
}) => {
  const parent = isApiKeyRequest(req) ? (req.user as { apiKey?: KeyDocument }).apiKey : undefined;

  if (!data || !parent) return data;

  const names = ((collection as { flattenedFields?: InheritField[] }).flattenedFields ?? [])
    .filter(inherits)
    .map(({ name }) => name);

  if (operation === 'create') {
    return { ...data, ...Object.fromEntries(names.map((name) => [name, parent[name] ?? null])) };
  }

  const original = (originalDoc ?? {}) as KeyDocument;
  const changed = names.find(
    (name) => name in data && !isDeepStrictEqual(data[name] ?? null, original[name] ?? null),
  );

  if (changed) {
    throw apiKeyError('api-keys.field-locked', {
      detail: `${keyName(parent)} can't change "${changed}" on a key.`,
      fields: [{ path: changed, message: "An API key can't change this field." }],
    });
  }

  return data;
};

const lastExpiry = Date.parse('9999-12-31T23:59:59.999Z');

const isoExpiry =
  /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2})))?$/;

function parseExpiry(value: string): number | null {
  const parts = isoExpiry.exec(value);

  if (!parts) return null;

  const [year, month, day, hour, minute, second, zoneHour, zoneMinute] = parts
    .slice(1)
    .map((part) => Number(part ?? 0));

  const valid =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= new Date(Date.UTC(year, month, 0)).getUTCDate() &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    zoneHour <= 23 &&
    zoneMinute <= 59;

  return valid ? expiryTime(value) : null;
}

function invalidExpiry(message: string) {
  return frogbotError('request.invalid', {
    detail: message,
    fields: [{ path: 'expiresAt', message }],
  });
}

function resolveExpiry(req: FrogBotRequest, asked: unknown): string | null {
  let expiresAt: number | null = null;

  if (asked !== undefined && asked !== null) {
    expiresAt = typeof asked === 'string' ? parseExpiry(asked) : null;
    if (expiresAt === null) {
      throw invalidExpiry('expiresAt must be a date, such as 2027-01-31T00:00:00.000Z.');
    }

    if (expiresAt <= Date.now()) throw invalidExpiry('expiresAt must be in the future.');
    if (expiresAt > lastExpiry) throw invalidExpiry('expiresAt must be before the year 10000.');
  }

  const parent = isApiKeyRequest(req) ? (req.user as { apiKey?: KeyDocument }).apiKey : undefined;
  const cap = expiryTime(parent?.expiresAt);

  if (cap !== null && (expiresAt === null || cap < expiresAt)) expiresAt = cap;

  return expiresAt === null ? null : new Date(expiresAt).toISOString();
}

type MintForOwnerOptions = Omit<MintApiKeyOptions, 'expiresAt'> & {
  owner: KeyID;
  mintedBy: KeyID | null;
  expiresAt: string | null;
  context?: Record<string, unknown>;
};

async function mintForOwner({
  req,
  collectionSlug,
  tokenPrefix,
  name,
  owner,
  mintedBy,
  expiresAt,
  data,
  context,
}: MintForOwnerOptions) {
  const token = createApiKeyToken({ tokenPrefix });
  const prefix = getApiKeyPrefix(token);
  const doc = (await req.frogbot.create({
    collection: collectionSlug,
    data: {
      ...foreignData(data),
      name,
      owner,
      prefix,
      tokenHash: hashApiKeyToken(token),
      canMint: data?.canMint === true,
      mintedBy,
      expiresAt,
    },
    overrideAccess: true,
    req,
    ...(context && { context }),
  })) as Record<string, unknown>;

  return {
    id: doc.id,
    name,
    prefix,
    token,
    canMint: data?.canMint === true,
    mintedBy,
    expiresAt,
    createdAt: doc.createdAt,
  };
}

/**
 * Mints a key for the signed-in user. A request made with an API key needs that key's `canMint`,
 * and the new key records it as `mintedBy`, copies its fields from other plugins and expires no
 * later than it. An `expiresAt` that isn't a future date is refused with a 400.
 */
export async function mintApiKey(options: MintApiKeyOptions) {
  const { owner, mintedBy } = requireMinter(options.req);
  const expiresAt = resolveExpiry(options.req, options.expiresAt);

  return mintForOwner({
    req: options.req,
    collectionSlug: options.collectionSlug,
    tokenPrefix: options.tokenPrefix,
    name: options.name,
    owner,
    mintedBy,
    expiresAt,
    data: options.data,
  });
}

type RevokedKey = KeyDocument & { id: KeyID; name: string; owner: KeyID };

type FindKeyOptions = RevokeApiKeyOptions & {
  rotator?: KeyID | null;
};

async function findKey({
  req,
  collectionSlug,
  id,
  anyOwner,
  rotator = requestKey(req),
}: FindKeyOptions) {
  const owner = req.user?.id;
  if (owner === undefined) throw signInRequired(req);
  if (isApiKeyRequest(req) && rotator == null) throw keyNotFound(req);

  const scope: Where[] = [
    { id: { equals: id } },
    ...(anyOwner ? [] : [{ owner: { equals: owner } }]),
    ...(rotator == null
      ? []
      : [{ or: [{ id: { equals: rotator } }, { mintedBy: { equals: rotator } }] }]),
  ];

  const result = await req.frogbot.find({
    collection: collectionSlug,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    where: scope.length === 1 ? scope[0] : { and: scope },
  });

  const key = result.docs[0] as KeyDocument | undefined;
  if (
    !key ||
    (typeof key.id !== 'string' && typeof key.id !== 'number') ||
    typeof key.name !== 'string' ||
    (typeof key.owner !== 'string' && typeof key.owner !== 'number')
  ) {
    throw keyNotFound(req);
  }

  return key as RevokedKey;
}

async function markRevoked(
  req: FrogBotRequest,
  collectionSlug: string,
  key: RevokedKey,
  now = new Date().toISOString(),
) {
  const revokedAt = typeof key.revokedAt === 'string' ? key.revokedAt : now;

  await req.frogbot.update({
    collection: collectionSlug,
    id: key.id,
    data: { revokedAt },
    overrideAccess: true,
    req,
  });

  return revokedAt;
}

async function liveMinted(req: FrogBotRequest, collectionSlug: string, id: KeyID) {
  const seen = new Set<KeyID>([id]);
  const live: KeyID[] = [];

  for (let parents = [id]; parents.length > 0;) {
    const { docs } = await req.frogbot.find({
      collection: collectionSlug,
      where: { mintedBy: { in: parents } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
      req,
    });

    const children = (docs as KeyDocument[]).filter((child) => !seen.has(child.id as KeyID));

    live.push(...children.filter((child) => !child.revokedAt).map((child) => child.id as KeyID));
    parents = children.map((child) => child.id as KeyID);
    parents.forEach((child) => seen.add(child));
  }

  return live;
}

/**
 * Counts the keys a cascading revoke of the key would also revoke. A key counts only for itself
 * and the keys it minted; any other key is not found.
 */
export async function countMintedApiKeys(options: RevokeApiKeyOptions) {
  const key = await findKey(options);

  return (await liveMinted(options.req, options.collectionSlug, key.id)).length;
}

/**
 * Revokes the key and, unless `cascade` is `false`, every live key below it in the `mintedBy`
 * tree, including keys under a key that was revoked on its own earlier. Those keys get the time of
 * this revoke. A key revokes only itself and the keys it minted; any other key is not found. A
 * signed-in session revokes any of its owner's keys.
 */
export async function revokeApiKey(options: RevokeApiKeyOptions) {
  const { req, collectionSlug } = options;
  const key = await findKey(options);
  const now = new Date().toISOString();
  const revokedAt = await markRevoked(req, collectionSlug, key, now);
  const live = options.cascade === false ? [] : await liveMinted(req, collectionSlug, key.id);

  if (live.length > 0) {
    await req.frogbot.update({
      collection: collectionSlug,
      where: { id: { in: live } },
      data: { revokedAt: now },
      depth: 0,
      overrideAccess: true,
      req,
    });
  }

  return { id: key.id, name: key.name, owner: key.owner, revokedAt };
}

export type RotateApiKeyOptions = Omit<RevokeApiKeyOptions, 'anyOwner'> & { tokenPrefix: string };

/**
 * Mints a key with the old key's name, owner, `canMint`, `mintedBy`, `expiresAt` and every field
 * another plugin added, with `req.context.apiKeyRotatedFrom` set to the old key's ID, then moves the keys the old
 * one minted to the new one and revokes the old one. A refused mint leaves the old key working. A
 * key rotates only itself and the keys it minted, and a session only its owner's keys, so nobody
 * receives a working key in someone else's name; any other key is not found. An expired key is
 * refused with a 400.
 */
export async function rotateApiKey({ req, collectionSlug, id, tokenPrefix }: RotateApiKeyOptions) {
  const { mintedBy: rotator } = requireMinter(req);
  const key = await findKey({ req, collectionSlug, id, rotator });
  if (isExpiredKey(key)) throw apiKeyError('api-keys.expired');

  const expiresAt = expiryTime(key.expiresAt);
  const minted = await mintForOwner({
    req,
    collectionSlug,
    tokenPrefix,
    name: key.name,
    owner: key.owner,
    mintedBy: keyID(key.mintedBy),
    expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
    data: key,
    context: { apiKeyRotatedFrom: key.id },
  });

  await req.frogbot.update({
    collection: collectionSlug,
    where: { mintedBy: { equals: key.id } },
    data: { mintedBy: minted.id },
    depth: 0,
    overrideAccess: true,
    req,
  });

  await markRevoked(req, collectionSlug, key);

  return minted;
}
